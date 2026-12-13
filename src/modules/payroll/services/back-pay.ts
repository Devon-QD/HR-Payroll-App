import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { findBackPay, type BackPayMonth } from "@/src/modules/payroll/data/get-back-pay";
import { buildEmployeePayRunSnapshot } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { isOwnRecord, type PayrollActor, type PayrollResult } from "@/src/modules/payroll/services/contract-salary";
import { createSupplementalRun } from "@/src/modules/payroll/services/create-supplemental-run";
import { planCorrectionDeltaForEmployee } from "@/src/modules/payroll/services/sync-correction-delta-lines";

export type BackPayAmount = { ok: true; gross: number; net: number } | { ok: false; reason: string };
const OUTCOMES = ["PAID_OUTSIDE", "NOT_OWED"] as const;

/** What the draft run would pay, by payroll's own calculation. Saves nothing. */
export async function workOutBackPay(month: BackPayMonth): Promise<BackPayAmount> {
  if (month.verdict.state !== "OWED") return { ok: false, reason: "Nothing to work out." };
  const { periodStart, periodEnd } = month;
  if (month.verdict.kind === "MISSED") {
    const row = await buildEmployeePayRunSnapshot(month.employeeId, periodEnd, { periodStart, periodEnd });
    if (!row?.isReady) return { ok: false, reason: row?.blockingIssues.join(" ") || "Payroll details are incomplete." };
    return { ok: true, gross: row.grossPay, net: row.netPay };
  }
  const source = await prisma.payslip.findFirst({ where: { payRunId: month.verdict.source.id, employeeId: month.employeeId, status: "POSTED" }, select: { snapshot: true } });
  const plan = await planCorrectionDeltaForEmployee({ employeeId: month.employeeId, periodStart, periodEnd, organizationName: "", sourceSnapshotRaw: source?.snapshot ?? null, manualLines: [] });
  if (!plan.snapshot) return { ok: false, reason: plan.message ?? "It could not be worked out." };
  return { ok: true, gross: plan.snapshot.grossPay, net: plan.snapshot.netPay };
}

/** A draft run for one month. Payroll reviews, approves and posts it as usual. */
export async function prepareBackPay(
  actor: PayrollActor & { defaultCurrency: string },
  input: { employeeId: string; periodId: string },
): Promise<PayrollResult & { payRunId?: string }> {
  if (await isOwnRecord(actor.userId, input.employeeId)) return { ok: false, message: "Somebody else has to prepare your own back pay." };
  const [month] = await findBackPay(prisma, actor.organizationId, [input.employeeId], input.periodId);
  if (!month || month.verdict.state !== "OWED") return { ok: false, message: "Nothing is waiting for that month any more." };
  const { runKind, source } = month.verdict;
  const amount = await workOutBackPay(month);
  if (!amount.ok) return { ok: false, message: `It can't be worked out yet. ${amount.reason}` };
  if (amount.net <= 0) return { ok: false, message: "That month comes to nothing more to pay. If they were paid too much, agree with them how it is put right." };
  const created = await createSupplementalRun({
    organization: { id: actor.organizationId, defaultCurrency: actor.defaultCurrency },
    actorUserId: actor.userId,
    audit: actor.audit,
    sourcePayRunId: source.id,
    runKind,
    employeeIds: [input.employeeId],
    notes: runKind === "OFF_CYCLE" ? `Back pay for ${month.periodName}. They were not on ${source.number}.` : `Back pay for ${month.periodName}. Their salary changed after ${source.number} was posted.`,
    check: async (tx) => {
      const [now] = await findBackPay(tx, actor.organizationId, [input.employeeId], input.periodId);
      if (now?.verdict.state === "OWED" && now.verdict.runKind === runKind) return null;
      return now?.verdict.state === "IN_RUN" ? `${month.periodName} is already on ${now.verdict.run.number}.` : "Nothing is waiting for that month any more.";
    },
  });
  return created.ok ? { ok: true, message: `${created.runNumber} is ready to review.`, payRunId: created.payRunId } : created;
}

export async function decideBackPay(
  actor: PayrollActor,
  input: { employeeId: string; periodId: string; outcome: string; amount: number | null; paidOn: string | null; note: string },
): Promise<PayrollResult> {
  const outcome = OUTCOMES.find((value) => value === input.outcome);
  const note = input.note.trim().slice(0, 500);
  if (!outcome) return { ok: false, message: "Choose what happened." };
  if (!note) return { ok: false, message: "Add a note that says how you know." };
  if (await isOwnRecord(actor.userId, input.employeeId)) return { ok: false, message: "Somebody else has to decide this for you." };
  const outside = outcome === "PAID_OUTSIDE";
  if (outside && input.amount !== null && !(input.amount > 0 && input.amount < 1e12)) return { ok: false, message: "Enter the amount, or leave it empty if you don't know it." };
  if (outside && input.paidOn && (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn) || input.paidOn > todayIsoDate())) return { ok: false, message: "The day it was paid can't be in the future." };
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "supplemental-pay", input.employeeId);
    const [month] = await findBackPay(tx, actor.organizationId, [input.employeeId], input.periodId);
    if (!month || (month.verdict.state !== "OWED" && month.verdict.state !== "BY_HAND")) return { ok: false, message: "Nothing is waiting for that month any more." };
    const decision = await tx.backPayDecision.create({
      data: {
        organizationId: actor.organizationId, employeeId: input.employeeId, payrollPeriodId: input.periodId, outcome, note,
        amount: outside && input.amount !== null ? new Prisma.Decimal(input.amount) : null,
        paidOn: outside && input.paidOn ? new Date(`${input.paidOn}T00:00:00.000Z`) : null,
        decidedByUserId: actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: "CREATE", entityType: "BackPayDecision", entityId: decision.id,
      description: `${outside ? "Recorded as paid outside the app" : "Recorded as not owed"}: ${month.periodName}.`,
      newValues: { employeeId: input.employeeId, outcome, amount: input.amount, paidOn: input.paidOn, note },
      ...actor.audit,
    });
    return { ok: true, message: "Saved." };
  });
}

export async function withdrawBackPayDecision(actor: PayrollActor, decisionId: string): Promise<PayrollResult> {
  const decision = await prisma.backPayDecision.findFirst({ where: { id: decisionId, organizationId: actor.organizationId }, select: { employeeId: true } });
  if (!decision) return { ok: false, message: "That decision could not be found." };
  if (await isOwnRecord(actor.userId, decision.employeeId)) return { ok: false, message: "Somebody else has to change this for you." };
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.backPayDecision.updateMany({ where: { id: decisionId, withdrawnAt: null }, data: { withdrawnAt: new Date(), withdrawnByUserId: actor.userId } });
    if (count === 0) return { ok: false, message: "It was already taken back." };
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: "UPDATE", entityType: "BackPayDecision", entityId: decisionId,
      description: "Took back a decision about back pay.", newValues: { employeeId: decision.employeeId }, ...actor.audit,
    });
    return { ok: true, message: "Taken back. The month is waiting again." };
  });
}
