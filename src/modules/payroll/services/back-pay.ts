import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { findBackPay, type BackPayMonth } from "@/src/modules/payroll/data/get-back-pay";
import { buildEmployeePayRunSnapshot } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { isOwnRecord, type PayrollActor, type PayrollResult } from "@/src/modules/payroll/services/contract-salary";
import { createSupplementalRun } from "@/src/modules/payroll/services/create-supplemental-run";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { backPayOwed } from "@/src/modules/payroll/lib/back-pay";
import { payRulesOn, type BackPayMethod } from "@/src/modules/payroll/lib/pay-rules";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { planCorrectionDeltaForEmployee } from "@/src/modules/payroll/services/sync-correction-delta-lines";

export type BackPayAmount =
  | { ok: true; gross: number; net: number; whenPaid?: false }
  /** Taxed when paid: before deductions, and the taxed part; the payslip works out the rest. */
  | { ok: true; gross: number; taxable: number; whenPaid: true }
  | { ok: false; reason: string };
const OUTCOMES = ["PAID_OUTSIDE", "NOT_OWED"] as const;

/** How back pay is taxed today, by the Pay rules in force. */
export async function backPayMethodToday(organizationId: string): Promise<BackPayMethod> {
  return payRulesOn((await getPayRules(organizationId)).versions, todayIsoDate()).backPay;
}

/** Taxed when paid: what the month comes to before deductions, by payroll's own calculation. */
async function workOutWhenPaid(month: BackPayMonth): Promise<BackPayAmount> {
  if (month.verdict.state !== "OWED") return { ok: false, reason: "Nothing to work out." };
  const { periodStart, periodEnd } = month;
  const should = await buildEmployeePayRunSnapshot(month.employeeId, periodEnd, { periodStart, periodEnd });
  if (!should?.isReady) return { ok: false, reason: should?.blockingIssues.join(" ") || "Payroll details are incomplete." };
  let paid: Parameters<typeof backPayOwed>[1] = null;
  if (month.verdict.kind === "SHORT") {
    const source = await prisma.payslip.findFirst({ where: { payRunId: month.verdict.source.id, employeeId: month.employeeId, status: "POSTED" }, select: { snapshot: true } });
    paid = parsePayslipSnapshot(source?.snapshot)?.payslip ?? null;
    if (!paid) return { ok: false, reason: `The payslip on ${month.verdict.source.number} could not be read.` };
  }
  const owed = backPayOwed(should.snapshot.payslip, paid);
  return { ok: true, gross: owed.amount, taxable: owed.taxable, whenPaid: true };
}

/** What the draft run would pay, by payroll's own calculation. Saves nothing. */
export async function workOutBackPay(month: BackPayMonth, method: BackPayMethod = "FOR_MONTH"): Promise<BackPayAmount> {
  if (method === "WHEN_PAID") return workOutWhenPaid(month);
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
  const method = await backPayMethodToday(actor.organizationId);
  const amount = await workOutBackPay(month, method);
  if (!amount.ok) return { ok: false, message: `It can't be worked out yet. ${amount.reason}` };
  if (amount.whenPaid) return addToNextPayslip(actor, month, amount);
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

/** Taxed when paid: the month goes on the next regular payslip, which payroll reviews and posts as usual. */
async function addToNextPayslip(
  actor: PayrollActor,
  month: BackPayMonth,
  amount: { gross: number; taxable: number },
): Promise<PayrollResult> {
  if (amount.gross <= 0) return { ok: false, message: "That month comes to nothing more to pay. If they were paid too much, agree with them how it is put right." };
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "supplemental-pay", month.employeeId);
    const [now] = await findBackPay(tx, actor.organizationId, [month.employeeId], month.periodId);
    if (now?.verdict.state !== "OWED") return { ok: false, message: "Nothing is waiting for that month any more." };
    const decision = await tx.backPayDecision.create({
      data: {
        organizationId: actor.organizationId, employeeId: month.employeeId, payrollPeriodId: month.periodId, outcome: "NEXT_PAYSLIP",
        amount: new Prisma.Decimal(amount.gross), taxableAmount: new Prisma.Decimal(amount.taxable),
        note: month.verdict.state === "OWED" && month.verdict.kind === "MISSED" ? `They were not on ${month.verdict.source.number}.` : "The salary changed after the month was paid.",
        decidedByUserId: actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: "CREATE", entityType: "BackPayDecision", entityId: decision.id,
      description: `Back pay for ${month.periodName} added to the next payslip.`,
      newValues: { employeeId: month.employeeId, outcome: "NEXT_PAYSLIP", amount: amount.gross, taxableAmount: amount.taxable },
      ...actor.audit,
    });
    return { ok: true, message: "It goes on their next regular payslip. A draft run that is already open shows it once you recalculate it." };
  });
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
  const decision = await prisma.backPayDecision.findFirst({ where: { id: decisionId, organizationId: actor.organizationId }, select: { employeeId: true, paidPayRunId: true } });
  if (!decision) return { ok: false, message: "We couldn't find this decision. It may have been deleted — refresh the page." };
  if (decision.paidPayRunId) return { ok: false, message: "It has been paid on a posted payslip, so it can't be taken back. Put any mistake right with a correction." };
  if (await isOwnRecord(actor.userId, decision.employeeId)) return { ok: false, message: "Somebody else has to change this for you." };
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.backPayDecision.updateMany({ where: { id: decisionId, withdrawnAt: null, paidPayRunId: null }, data: { withdrawnAt: new Date(), withdrawnByUserId: actor.userId } });
    if (count === 0) return { ok: false, message: "It was already taken back." };
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: "UPDATE", entityType: "BackPayDecision", entityId: decisionId,
      description: "Took back a decision about back pay.", newValues: { employeeId: decision.employeeId }, ...actor.audit,
    });
    return { ok: true, message: "Taken back. The month is waiting again." };
  });
}
