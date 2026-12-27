/**
 * NIS sickness benefit claims on a sick leave case (extended sick leave,
 * step 6).
 *
 * A claim is tracked by HR or payroll: dates, reference, status. Its estimate
 * is worked out when saved, from the salary and the dated Pay rules, and is
 * guidance only. The confirmed amount, typed in by payroll from NIBTT's
 * decision, is the only figure that reduces pay: each request's NIS benefit
 * offset is the total of the confirmed claims linked to it, saved through the
 * existing NIS benefit rules (taken off once, by the next regular payslip).
 */

import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { leaveCountsForPay } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { checkNisClaim, estimateNisClaim, overlapsAnother, type CheckedClaim } from "@/src/modules/hr/lib/sick-nis-claim-rules";
import { resolveStatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { salaryOn, toSalarySteps } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { deleteNisBenefit, saveNisBenefit } from "@/src/modules/payroll/services/nis-benefit";

const isoDay = (value: Date) => value.toISOString().slice(0, 10);
const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

export type ClaimFormInput = {
  caseId: string;
  claimId: string | null;
  status: string;
  coversFrom: string;
  coversTo: string;
  reference: string | null;
  submittedOn: string | null;
  decidedOn: string | null;
  /** Null when not typed in; ignored unless the actor may manage payroll. */
  confirmedAmount: number | null;
  note: string | null;
};

export type ClaimActor = Actor & { audit: AuditRequestMetadata; canManagePayroll: boolean };

async function loadCase(organizationId: string, caseId: string) {
  const sickCase = await prisma.sickCase.findFirst({
    where: { id: caseId, organizationId },
    select: {
      id: true,
      caseNumber: true,
      employeeId: true,
      requests: { select: { id: true, status: true, startDate: true, endDate: true, contractId: true } },
      nisClaims: { select: { id: true, coversFrom: true, coversTo: true, leaveRequestId: true, confirmedAmount: true } },
    },
  });
  if (!sickCase) return null;
  const counted = sickCase.requests.filter((r) => leaveCountsForPay(r.status)).sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  return { sickCase, counted };
}

/** Works out the estimate for a claim: null when the salary is not known. */
async function estimateFor(organizationId: string, contractId: string, claim: CheckedClaim, firstClaim: boolean) {
  const [contract, rules, bundle] = await Promise.all([
    prisma.employmentContract.findUnique({ where: { id: contractId }, select: { baseSalary: true, salarySteps: { select: { effectiveFrom: true, baseSalary: true } } } }),
    getPayRules(organizationId),
    resolveStatutoryConfigBundle(claim.coversFrom),
  ]);
  if (!contract) return null;
  const salary = salaryOn({ baseSalary: contract.baseSalary == null ? null : Number(contract.baseSalary), salarySteps: toSalarySteps(contract.salarySteps) }, claim.coversFrom);
  const floors = bundle.nisClasses.map((c) => Number(c.monthlyMin)).filter((n) => Number.isFinite(n));
  const version = payRulesOn(rules.versions, claim.coversFrom);
  return estimateNisClaim({
    monthlySalary: salary,
    insurableCap: floors.length ? Math.max(...floors) : null,
    from: claim.coversFrom,
    to: claim.coversTo,
    waitingDays: version.nisSickWaitingDays,
    benefitPercent: version.nisSickBenefitPercent,
    firstClaim,
  });
}

/** Records or changes a claim; a confirmed amount goes on its request's NIS benefit offset. */
export async function saveNisClaim(actor: ClaimActor, input: ClaimFormInput): Promise<Result<{ claimId: string; note: string | null }>> {
  const loaded = await loadCase(actor.organizationId, input.caseId);
  if (!loaded) return refuse("We couldn't find this case. Refresh the page.");
  const { sickCase, counted } = loaded;
  if (counted.length === 0) return refuse("This case has no approved or recorded sick leave to claim for.");
  const existing = input.claimId ? sickCase.nisClaims.find((c) => c.id === input.claimId) ?? null : null;
  if (input.claimId && !existing) return refuse("We couldn't find this claim. Refresh the page.");
  if (!actor.canManagePayroll && input.confirmedAmount != null && Number(existing?.confirmedAmount ?? NaN) !== input.confirmedAmount) {
    return refuse("Only payroll enters the confirmed amount, because it changes pay.");
  }
  const checked = checkNisClaim({
    ...input,
    // Someone without payroll keeps the amount already there.
    confirmedAmount: actor.canManagePayroll ? input.confirmedAmount : existing?.confirmedAmount == null ? null : Number(existing.confirmedAmount),
    caseFrom: isoDay(counted[0]!.startDate),
    caseTo: isoDay(counted.reduce((last, r) => (r.endDate > last ? r.endDate : last), counted[0]!.endDate)),
  });
  if (!checked.ok) return refuse(checked.message);
  const claim = checked.claim;
  const others = sickCase.nisClaims.filter((c) => c.id !== existing?.id).map((c) => ({ coversFrom: isoDay(c.coversFrom), coversTo: isoDay(c.coversTo) }));
  if (overlapsAnother(claim, others)) return refuse("Another claim already covers some of these days.");

  // The request the benefit comes off: the one with the claim's last day.
  const request = counted.find((r) => isoDay(r.startDate) <= claim.coversTo && claim.coversTo <= isoDay(r.endDate)) ?? counted.at(-1)!;
  const firstClaim = others.every((o) => o.coversFrom > claim.coversFrom);
  const estimate = await estimateFor(actor.organizationId, request.contractId, claim, firstClaim);

  const saved = await prisma.$transaction(async (tx) => {
    const data = {
      status: claim.status,
      reference: claim.reference,
      coversFrom: asDate(claim.coversFrom),
      coversTo: asDate(claim.coversTo),
      submittedOn: claim.submittedOn ? asDate(claim.submittedOn) : null,
      decidedOn: claim.decidedOn ? asDate(claim.decidedOn) : null,
      estimatedAmount: estimate?.amount ?? null,
      estimateBasis: estimate?.basis ?? null,
      confirmedAmount: claim.confirmedAmount,
      leaveRequestId: request.id,
      note: input.note?.trim().slice(0, 300) || null,
      updatedByUserId: actor.userId,
    };
    const row = existing
      ? await tx.sickNisClaim.update({ where: { id: existing.id }, data, select: { id: true } })
      : await tx.sickNisClaim.create({ data: { ...data, organizationId: actor.organizationId, caseId: sickCase.id, createdByUserId: actor.userId }, select: { id: true } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: existing ? "UPDATE" : "CREATE",
      entityType: "SickNisClaim", entityId: row.id,
      description: `${existing ? "Changed" : "Recorded"} an NIS sickness claim on case ${sickCase.caseNumber}.`,
      oldValues: existing ? { coversFrom: isoDay(existing.coversFrom), coversTo: isoDay(existing.coversTo), confirmedAmount: existing.confirmedAmount == null ? null : Number(existing.confirmedAmount) } : undefined,
      newValues: { employeeId: sickCase.employeeId, status: claim.status, coversFrom: claim.coversFrom, coversTo: claim.coversTo, estimatedAmount: estimate?.amount ?? null, confirmedAmount: claim.confirmedAmount },
      ...actor.audit,
    });
    return row;
  });

  // Each request touched gets the total of its confirmed claims as its offset.
  const touched = [...new Set([request.id, existing?.leaveRequestId].filter((id): id is string => Boolean(id)))];
  const notes: string[] = [];
  if (actor.canManagePayroll) {
    for (const leaveRequestId of touched) {
      const note = await syncOffset(actor, sickCase.caseNumber, leaveRequestId);
      if (note) notes.push(note);
    }
  }
  return { ok: true, message: notes.length ? `Saved. ${notes.join(" ")}` : "Saved.", claimId: saved.id, note: notes.join(" ") || null };
}

/** Deletes a claim not yet taken off pay. */
export async function deleteNisClaim(actor: ClaimActor, input: { caseId: string; claimId: string }): Promise<Result> {
  const claim = await prisma.sickNisClaim.findFirst({
    where: { id: input.claimId, caseId: input.caseId, organizationId: actor.organizationId },
    select: { id: true, leaveRequestId: true, confirmedAmount: true, coversFrom: true, coversTo: true, sickCase: { select: { caseNumber: true, employeeId: true } } },
  });
  if (!claim) return refuse("We couldn't find this claim. Refresh the page.");
  if (claim.confirmedAmount != null && !actor.canManagePayroll) return refuse("This claim has a confirmed amount, so only payroll can delete it.");
  if (claim.leaveRequestId && claim.confirmedAmount != null) {
    const taken = await prisma.nisBenefitOffset.findFirst({ where: { leaveRequestId: claim.leaveRequestId, paidPayRunId: { not: null } }, select: { id: true } });
    if (taken) return refuse("Its benefit was taken off a posted payslip, so it can't be deleted. Put any mistake right with a correction.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.sickNisClaim.delete({ where: { id: claim.id } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "DELETE",
      entityType: "SickNisClaim", entityId: claim.id,
      description: `Deleted an NIS sickness claim on case ${claim.sickCase.caseNumber}.`,
      oldValues: { employeeId: claim.sickCase.employeeId, coversFrom: isoDay(claim.coversFrom), coversTo: isoDay(claim.coversTo), confirmedAmount: claim.confirmedAmount == null ? null : Number(claim.confirmedAmount) },
      ...actor.audit,
    });
  });
  const note = claim.leaveRequestId && actor.canManagePayroll ? await syncOffset(actor, claim.sickCase.caseNumber, claim.leaveRequestId) : null;
  return { ok: true, message: note ? `Deleted. ${note}` : "Deleted." };
}

/**
 * Sets a request's NIS benefit offset to the total of its confirmed claims.
 * Returns a short note for the person when it could not (or need not) be set.
 */
async function syncOffset(actor: ClaimActor, caseNumber: string, leaveRequestId: string): Promise<string | null> {
  const [claims, leave] = await Promise.all([
    prisma.sickNisClaim.findMany({ where: { leaveRequestId, confirmedAmount: { not: null } }, select: { confirmedAmount: true } }),
    prisma.leaveRequest.findUnique({ where: { id: leaveRequestId }, select: { leaveType: { select: { name: true, offsetsNisBenefit: true, nisBenefitTopsUp: true } }, nisBenefitOffset: { select: { amount: true, paidPayRunId: true } } } }),
  ]);
  if (!leave) return null;
  const total = Math.round(claims.reduce((sum, c) => sum + Number(c.confirmedAmount), 0) * 100) / 100;
  const current = leave.nisBenefitOffset;
  if (current?.paidPayRunId) {
    return Number(current.amount) === total ? null : "The NIS benefit for this leave was already taken off a posted payslip, so pay doesn't change. Put any difference right with a correction.";
  }
  if (!leave.leaveType.offsetsNisBenefit) {
    return total > 0 ? `${leave.leaveType.name} doesn't take the NIS benefit off pay, so nothing comes off. Turn it on for the leave type if it should.` : null;
  }
  const note = `From NIS sickness claims on case ${caseNumber}.`;
  if (total > 0) {
    if (current && Number(current.amount) === total) return null;
    const result = await saveNisBenefit(actor, { leaveRequestId, amount: total, note });
    return result.ok ? leave.leaveType.nisBenefitTopsUp ? "Their next regular payslip after the leave ends makes it up to full pay, counting the confirmed amount." : "The confirmed amount comes off their next regular payslip after the leave ends." : result.message;
  }
  if (current) {
    const result = await deleteNisBenefit(actor, leaveRequestId);
    return result.ok ? "Nothing comes off their pay for this leave now." : result.message;
  }
  return null;
}
