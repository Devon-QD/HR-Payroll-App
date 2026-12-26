/**
 * Final pay for a leaver, from choosing to paid. One place works out the
 * figures (the same calculation the pay run uses), and every step here checks
 * again before it saves: who may do it, what is still to decide, and whether
 * a figure changed since it was sent.
 */
import { randomUUID } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertClaimed, ConcurrentChangeError, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { isOnPayrollApproverRoute, payrollTwoPersonRule } from "@/src/modules/approvals/services/payroll-approval-guard";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { completeOffboardingTask } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { buildEmployeePayRunSnapshot, type PayRunEmployeeSnapshot } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import {
  finalPayChange,
  leftToDecide,
  listWords,
  needsLoanChoice,
  parseExtraLines,
  parseFinalPayFigures,
  parseLoanChoices,
  toFinalPayFigures,
  type FinalPayFigures,
  type FinalPayLoanChoice,
  type FinalPayStatus,
} from "@/src/modules/payroll/lib/final-pay";
import { earlyExitBlocker, gratuityEnd, parseEarlyExitGratuity, snapshotEndDate, type EarlyExitGratuity } from "@/src/modules/payroll/lib/gratuity-early-exit";
import { buildMonthlyPeriodBounds } from "@/src/modules/payroll/lib/pay-period";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { isRecurringItemActiveForPeriod, resolveRecurringItemPeriodAmount } from "@/src/modules/payroll/lib/recurring-payroll-items";
import { contractOnLastDay, finalPayLines, placeFinalPaysOnRun, takeFinalPayOffRun, unapproveFinalPayGratuity } from "@/src/modules/payroll/services/place-final-pay";
import { rebuildDraftPayslipFromLineItems } from "@/src/modules/payroll/services/recalculate-draft-pay-run";
import { loadEmployeeRecurringItems } from "@/src/modules/payroll/services/recurring-payroll-balances";
import { GratuityNotWorkedOut, loadContractForSettlement, saveGratuitySettlement, workOutGratuity } from "@/src/modules/payroll/services/work-out-gratuity";

export type FinalPayActor = {
  organizationId: string;
  userId: string;
  employeeId: string | null;
  permissions: readonly string[];
  audit: AuditRequestMetadata;
};
export type FinalPayResult = { ok: boolean; message: string };

const ok = (message: string): FinalPayResult => ({ ok: true, message });
const refuse = (message: string): FinalPayResult => ({ ok: false, message });
const iso = (value: Date) => value.toISOString().slice(0, 10);
const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const OPEN_RUN = ["DRAFT", "APPROVED"];
const GONE = "We couldn't find this final pay. The exit may have been cancelled. Refresh the page.";

export type GratuityAmounts = { gross: number; tax: number; net: number; how: string; none: string | null };
export type FinalPayGratuity = {
  contractId: string;
  early: boolean;
  contractEnd: string | null;
  choice: EarlyExitGratuity | null;
  /** What each choice pays (early), or the one amount (full term). Null when it can't be worked out. */
  timeWorked: GratuityAmounts | null;
  problem: string | null;
  /** Approved or paid from the Gratuity page, so it is not decided here. */
  settledElsewhere: "APPROVED" | "SCHEDULED" | "PAID" | null;
  /** On a pay run through the Gratuity page: never added a second time. */
  onOtherRun: boolean;
  /** What this final pay includes. */
  included: { gross: number; tax: number } | null;
  /** The saved row these amounts came from, so approving can check it has not moved. */
  saved: { id: string; status: string; updatedAt: Date } | null;
};
export type FinalPayLoan = {
  itemId: string;
  name: string;
  owed: number;
  usual: number;
  choice: FinalPayLoanChoice | null;
  agreement: string | null;
};
export type FinalPayWorking = NonNullable<Awaited<ReturnType<typeof workOutFinalPay>>>;

function gratuityHow(row: { formulaKind: string; ratePercent: number; months: number; earnings: number }): string {
  return row.formulaKind === "PCT_OF_TERM_EARNINGS"
    ? `${row.ratePercent}% of ${money(row.earnings)} earned over ${row.months} months`
    : `By the gratuity policy, for ${row.months} months`;
}

/** Everything about one leaver's final pay, worked out now. */
export async function workOutFinalPay(organizationId: string, caseId: string) {
  const exit = await prisma.employeeOffboardingCase.findFirst({
    where: { id: caseId, organizationId, status: { not: "CANCELLED" } },
    select: {
      id: true, caseNumber: true, status: true, reasonCode: true, lastWorkingDate: true, employeeId: true,
      tasks: { where: { code: "FINAL_PAY_CHECK" }, select: { id: true, status: true, completedAt: true } },
      employee: { select: { firstName: true, lastName: true, preferredName: true, employeeNumber: true } },
      finalPay: { include: { payRun: { select: { id: true, runNumber: true, status: true, postedAt: true } } } },
    },
  });
  if (!exit) return null;
  const finalPay = exit.finalPay;
  const status = (finalPay?.status ?? "DRAFT") as FinalPayStatus;
  const name = `${exit.employee.preferredName ?? exit.employee.firstName} ${exit.employee.lastName}`.trim();
  const firstName = exit.employee.preferredName ?? exit.employee.firstName;
  const lastDay = exit.lastWorkingDate ? iso(exit.lastWorkingDate) : null;
  const base = { caseId: exit.id, caseNumber: exit.caseNumber, exitStatus: exit.status, reasonCode: exit.reasonCode, employeeId: exit.employeeId, name, firstName, employeeNumber: exit.employee.employeeNumber, lastDay, finalPay, status, task: exit.tasks[0] ?? null };
  const problems: string[] = [];
  if (!lastDay) {
    return { ...base, month: null, contract: null, gratuity: null, loans: [] as FinalPayLoan[], extraLines: [], snapshot: null, figures: null, change: null, left: [] as string[], problems: ["No last working day is recorded on the exit yet."], run: null, paidOn: null, bank: null };
  }

  const month = buildMonthlyPeriodBounds(lastDay.slice(0, 7))!;
  const period = { periodStart: month.periodStart, periodEnd: month.periodEnd };
  const [contractRow, items, posted, openRun] = await Promise.all([
    prisma.employmentContract.findFirst({ where: { employeeId: exit.employeeId, ...contractOnLastDay(exit.lastWorkingDate!) }, orderBy: { startDate: "desc" }, select: { id: true } }),
    loadEmployeeRecurringItems(prisma, exit.employeeId),
    prisma.payslip.findFirst({
      where: { employeeId: exit.employeeId, status: "POSTED", baseSalary: { gt: 0 }, payrollPeriod: { periodKey: month.periodKey }, payRun: { organizationId, runKind: { in: ["REGULAR", "OFF_CYCLE"] } } },
      orderBy: { createdAt: "asc" },
      select: { id: true, snapshot: true, payRun: { select: { id: true, runNumber: true, postedAt: true } } },
    }),
    prisma.payRun.findFirst({
      where: { organizationId, status: { in: ["DRAFT", "APPROVED"] }, runKind: { in: ["REGULAR", "OFF_CYCLE"] }, payrollPeriod: { periodKey: month.periodKey }, payslips: { some: { employeeId: exit.employeeId } } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, runNumber: true, status: true,
        payslips: {
          where: { employeeId: exit.employeeId },
          select: { status: true, lineItems: { select: { id: true, lineType: true, code: true, label: true, amount: true, isTaxable: true, notes: true } } },
        },
      },
    }),
  ]);
  const contract = contractRow ? await loadContractForSettlement(contractRow.id) : null;
  if (!contract) {
    problems.push("No contract covers their last working day.");
  } else {
    const contractLast = gratuityEnd(contract).end;
    if (!contractLast || iso(contractLast) !== lastDay) {
      problems.push(`Their contract ${contractLast ? `ends on ${iso(contractLast)}` : "has no end date"}, not on their last working day. Close the contract with the last working day first, or the salary would be wrong.`);
    }
  }

  // Loans still owed on the last payslip.
  const chosen = parseLoanChoices(finalPay?.loanChoices);
  const loans: FinalPayLoan[] = items
    .filter((item) => needsLoanChoice({ kind: item.definition.kind, category: item.definition.category, remainingBalance: item.remainingBalance }) && isRecurringItemActiveForPeriod(item, period.periodStart, period.periodEnd))
    .map((item) => {
      const choice = chosen.find((row) => row.itemId === item.id);
      return { itemId: item.id, name: item.definition.name, owed: item.remainingBalance!, usual: resolveRecurringItemPeriodAmount(item), choice: choice?.choice ?? null, agreement: choice?.agreement ?? null };
    });

  const gratuity = contract?.gratuityEligible ? await finalPayGratuity(contract, status, finalPay?.payRunId ?? null) : null;
  if (gratuity?.problem) problems.push(`Gratuity: ${gratuity.problem}`);

  const slip = openRun?.payslips[0] ?? null;
  const onRun = finalPay?.payRunId != null && finalPay.payRunId === openRun?.id;
  const placed = new Set(finalPay?.placedLineIds ?? []);
  const slipLines = (slip?.lineItems ?? []).map((line) => ({ ...line, amount: Number(line.amount) }));
  const lineItems = onRun
    ? slipLines
    : [
        ...slipLines.filter((line) => !placed.has(line.id) && (gratuity?.onOtherRun || !["GRATUITY", "GRATUITY_TAX"].includes(line.code))),
        ...finalPayLines({ gratuity: gratuity?.included ?? null, extraLines: finalPay?.extraLines }),
      ];

  let snapshot: PayRunEmployeeSnapshot | null = null;
  let figures: FinalPayFigures | null = null;
  if (posted) {
    const payslip = parsePayslipSnapshot(posted.snapshot)?.payslip;
    figures = payslip ? toFinalPayFigures(payslip) : null;
  } else if (contract) {
    snapshot = await buildEmployeePayRunSnapshot(exit.employeeId, period.periodEnd, {
      ...period,
      lineItems,
      loanChoices: { lastDay, byItem: Object.fromEntries(loans.map((loan) => [loan.itemId, loan.choice ?? ("NONE" as const)])) },
    });
    if (snapshot && !snapshot.isReady) problems.push(...snapshot.blockingIssues);
    figures = snapshot ? toFinalPayFigures(snapshot.snapshot.payslip) : null;
  }
  if (slip?.status === "EXCLUDED" && status !== "PAID") problems.push(`They are left out of pay run ${openRun!.runNumber}. Include them there first.`);

  const sent = parseFinalPayFigures(finalPay?.figures);
  const change = figures && !posted && (status === "SENT" || status === "APPROVED") ? finalPayChange(sent, figures) : null;
  return {
    ...base,
    month: { key: month.periodKey, name: month.name },
    contract: contract ? { id: contract.id, jobTitle: contract.jobTitle, startDate: iso(contract.startDate) } : null,
    gratuity, loans,
    extraLines: parseExtraLines(finalPay?.extraLines),
    snapshot, figures, change,
    left: leftToDecide({ gratuity: gratuity && !gratuity.settledElsewhere ? gratuity : null, loans }),
    problems: [...new Set(problems)],
    run: openRun ? { id: openRun.id, runNumber: openRun.runNumber, status: openRun.status, onRun } : null,
    paidOn: posted ? { payslipId: posted.id, payRunId: posted.payRun.id, runNumber: posted.payRun.runNumber, at: posted.payRun.postedAt } : null,
    bank: null,
  };
}

async function finalPayGratuity(contract: NonNullable<Awaited<ReturnType<typeof loadContractForSettlement>>>, status: FinalPayStatus, payRunId: string | null): Promise<FinalPayGratuity> {
  const saved = await prisma.employeeGratuitySettlement.findUnique({
    where: { contractId: contract.id },
    select: { id: true, updatedAt: true, status: true, grossAmount: true, taxAmount: true, netAmount: true, earlyExitGratuity: true, calculationSnapshot: true, formulaKind: true, ratePercent: true, serviceYears: true, contractMonths: true, eligibleGrossEarnings: true, payRunId: true },
  });
  const { end, early } = gratuityEnd(contract);
  const ours = status !== "DRAFT";
  const live = saved && saved.status !== "VOID" ? saved : null;
  const savedChoice = parseEarlyExitGratuity(live?.earlyExitGratuity);
  const current = live != null && earlyExitBlocker({ contract, choice: savedChoice, calculatedTo: snapshotEndDate(live.calculationSnapshot) }) == null;
  const choice = early && current ? savedChoice : null;
  const settledElsewhere = !ours && live && (live.status === "APPROVED" || live.status === "SCHEDULED" || live.status === "PAID") ? live.status : null;
  const fromSaved = (): GratuityAmounts => ({
    gross: Number(live!.grossAmount), tax: Number(live!.taxAmount), net: Number(live!.netAmount), none: null,
    how: gratuityHow({ formulaKind: live!.formulaKind, ratePercent: Number(live!.ratePercent), months: savedMonths(live!), earnings: Number(live!.eligibleGrossEarnings) }),
  });
  let timeWorked: GratuityAmounts | null = null;
  let problem: string | null = null;
  if (ours || settledElsewhere) {
    timeWorked = live && !(early && savedChoice === "NONE") ? fromSaved() : null;
  } else {
    try {
      const { amounts } = await workOutGratuity(contract, early ? "TIME_WORKED" : null);
      timeWorked = {
        gross: amounts.estimatedGrossGratuity, tax: amounts.estimatedTax, net: amounts.estimatedNetGratuity, none: amounts.ineligibleReason ?? null,
        how: gratuityHow({ formulaKind: amounts.formulaKind, ratePercent: amounts.ratePercent, months: Math.round(amounts.serviceYears * 1200) / 100, earnings: amounts.estimatedGrossEarnings }),
      };
    } catch (error) {
      if (!(error instanceof GratuityNotWorkedOut)) throw error;
      problem = error.message;
    }
  }
  // Paid or already going out from the Gratuity page: not added a second time.
  const elsewhere = live != null && (live.status === "SCHEDULED" || live.status === "PAID") && live.payRunId !== payRunId;
  const counts = !elsewhere && timeWorked != null && timeWorked.gross > 0 && (!early || (choice ?? (settledElsewhere ? savedChoice : null)) === "TIME_WORKED");
  return {
    contractId: contract.id, early, contractEnd: contract.endDate ? iso(contract.endDate) : end ? iso(end) : null,
    choice: early ? (settledElsewhere || ours ? savedChoice : choice) : null,
    timeWorked, problem, settledElsewhere, onOtherRun: elsewhere,
    included: counts ? { gross: timeWorked!.gross, tax: timeWorked!.tax } : null,
    saved: live ? { id: live.id, status: live.status, updatedAt: live.updatedAt } : null,
  };
}

const savedMonths = (row: { serviceYears: { toString(): string } | null; contractMonths: number }) =>
  row.serviceYears != null ? Math.round(Number(row.serviceYears) * 1200) / 100 : row.contractMonths;

/** Why somebody may not prepare this final pay, or null. */
function preparerProblem(actor: FinalPayActor, working: { employeeId: string }): string | null {
  if (!actor.permissions.includes("payroll.manage")) return "Only people who run payroll can work on final pay.";
  if (actor.employeeId === working.employeeId) return "This is your own final pay, so somebody else has to work on it.";
  return null;
}

/** Why this person may not approve it, or null when they may. */
export async function finalPayApproverProblem(actor: Omit<FinalPayActor, "audit">, working: { employeeId: string; finalPay: { sentByUserId: string | null } | null }): Promise<string | null> {
  if (actor.employeeId === working.employeeId) return "This is your own final pay, so somebody else has to approve it.";
  const [onRoute, twoPerson] = await Promise.all([
    isOnPayrollApproverRoute({ organizationId: actor.organizationId, processKey: "payroll:run", actor }),
    payrollTwoPersonRule(actor.organizationId),
  ]);
  if (!onRoute) return "Final pay is approved by the people who approve pay runs.";
  if (twoPerson && working.finalPay?.sentByUserId === actor.userId) return "You sent this, so another payroll person has to approve it.";
  return null;
}

async function edit(
  actor: FinalPayActor,
  caseId: string,
  description: string,
  change: (row: { loanChoices: unknown; extraLines: unknown }) => { loanChoices?: Prisma.InputJsonValue; extraLines?: Prisma.InputJsonValue },
  employeeId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "final-pay", caseId);
    const row = await tx.finalPay.upsert({
      where: { offboardingCaseId: caseId },
      create: { organizationId: actor.organizationId, employeeId, offboardingCaseId: caseId },
      update: {},
    });
    if (row.status !== "DRAFT") throw new ConcurrentChangeError("This final pay was already sent. Take it back first to change it.");
    await tx.finalPay.update({ where: { id: row.id }, data: change(row) });
    await audit(tx, actor, row.id, description);
  });
}

function audit(tx: Prisma.TransactionClient, actor: Pick<FinalPayActor, "organizationId" | "audit"> & { userId: string | null }, id: string, description: string, newValues?: Prisma.InputJsonObject) {
  return recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "payroll", action: "UPDATE", entityType: "FinalPay", entityId: id, description, ...(newValues ? { newValues } : {}), ...actor.audit });
}

/** Loads it for a change by the person preparing it. */
async function toPrepare(actor: FinalPayActor, caseId: string) {
  const working = await workOutFinalPay(actor.organizationId, caseId);
  if (!working) return { working: null, problem: GONE };
  const problem = preparerProblem(actor, working)
    ?? (working.status !== "DRAFT" ? "This final pay was already sent. Take it back first to change it." : null)
    ?? (working.paidOn ? `${working.month!.name} was already paid on ${working.paidOn.runNumber}, so it can't be changed here.` : null);
  return problem ? { working: null, problem } : { working, problem: null };
}

export async function chooseFinalPayGratuity(actor: FinalPayActor, caseId: string, choice: EarlyExitGratuity): Promise<FinalPayResult> {
  const { working, problem } = await toPrepare(actor, caseId);
  if (!working) return refuse(problem!);
  if (!working.gratuity?.early) return refuse("There is no gratuity choice to make for this contract.");
  if (working.gratuity.settledElsewhere) return refuse("This gratuity was already approved on the Gratuity page.");
  const contract = await loadContractForSettlement(working.gratuity.contractId);
  if (!contract) return refuse(GONE);
  await saveGratuitySettlement({ contract, earlyExit: choice, organizationId: actor.organizationId, actorUserId: actor.userId, metadata: actor.audit });
  await edit(actor, caseId, `Final pay of ${working.name}: ${choice === "NONE" ? "no gratuity" : "gratuity for time worked"}.`, () => ({}), working.employeeId);
  return ok(choice === "NONE" ? "No gratuity." : "Gratuity for time worked.");
}

export async function chooseFinalPayLoan(actor: FinalPayActor, caseId: string, input: { itemId: string; choice: FinalPayLoanChoice; agreement: string | null }): Promise<FinalPayResult> {
  const { working, problem } = await toPrepare(actor, caseId);
  if (!working) return refuse(problem!);
  const loan = working.loans.find((row) => row.itemId === input.itemId);
  if (!loan) return refuse("Nothing is owed on this any more. Refresh the page.");
  const agreement = input.choice === "ALL" ? input.agreement?.trim().slice(0, 300) || null : null;
  await edit(
    actor,
    caseId,
    `Final pay of ${working.name}: ${loan.name}, ${input.choice === "ALL" ? `take all of it${agreement ? ` (${agreement})` : ""}` : input.choice === "USUAL" ? "take the usual amount" : "take nothing"}.`,
    (row) => ({ loanChoices: [...parseLoanChoices(row.loanChoices).filter((item) => item.itemId !== loan.itemId), { itemId: loan.itemId, choice: input.choice, agreement }] }),
    working.employeeId,
  );
  return ok("Saved.");
}

export async function addFinalPayLine(actor: FinalPayActor, caseId: string, input: { kind: "EARNING" | "DEDUCTION"; label: string; amount: number; isTaxable: boolean }): Promise<FinalPayResult> {
  const { working, problem } = await toPrepare(actor, caseId);
  if (!working) return refuse(problem!);
  const label = input.label.trim().slice(0, 80);
  const amount = Math.round(input.amount * 100) / 100;
  if (!label) return refuse("Say what it is for.");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 9_999_999) return refuse("Enter an amount above zero.");
  if (working.extraLines.length >= 20) return refuse("That is the most lines one final pay can have.");
  await edit(
    actor,
    caseId,
    `Final pay of ${working.name}: added ${input.kind === "EARNING" ? "pay" : "a deduction"}, ${label}, ${money(amount)}.`,
    (row) => ({ extraLines: [...parseExtraLines(row.extraLines), { id: randomUUID(), kind: input.kind, label, amount, isTaxable: input.kind === "EARNING" && input.isTaxable }] }),
    working.employeeId,
  );
  return ok(`${label} added.`);
}

export async function removeFinalPayLine(actor: FinalPayActor, caseId: string, lineId: string): Promise<FinalPayResult> {
  const { working, problem } = await toPrepare(actor, caseId);
  if (!working) return refuse(problem!);
  const line = working.extraLines.find((row) => row.id === lineId);
  if (!line) return refuse("That line is already gone.");
  await edit(actor, caseId, `Final pay of ${working.name}: removed ${line.label}, ${money(line.amount)}.`, (row) => ({ extraLines: parseExtraLines(row.extraLines).filter((item) => item.id !== lineId) }), working.employeeId);
  return ok(`${line.label} removed.`);
}

export async function sendFinalPay(actor: FinalPayActor, caseId: string): Promise<FinalPayResult> {
  const first = await toPrepare(actor, caseId);
  if (!first.working) return refuse(first.problem!);
  if (first.working.left.length > 0) return refuse(`Still to decide: ${listWords(first.working.left)}.`);
  if (first.working.problems.length > 0) return refuse(first.working.problems[0]!);

  // The gratuity is saved as it stands today, so what is approved is what was shown.
  const gratuity = first.working.gratuity;
  if (gratuity && !gratuity.settledElsewhere) {
    const contract = await loadContractForSettlement(gratuity.contractId);
    if (!contract) return refuse(GONE);
    await saveGratuitySettlement({ contract, earlyExit: gratuity.early ? gratuity.choice : null, organizationId: actor.organizationId, actorUserId: actor.userId, metadata: actor.audit });
  }
  const working = await workOutFinalPay(actor.organizationId, caseId);
  if (!working?.figures) return refuse(GONE);
  if (working.figures.netPay < 0) return refuse("More is taken off than is paid. Change a choice or a deduction first.");

  await prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "final-pay", caseId);
    const row = await tx.finalPay.upsert({ where: { offboardingCaseId: caseId }, create: { organizationId: actor.organizationId, employeeId: working.employeeId, offboardingCaseId: caseId }, update: {} });
    const claimed = await tx.finalPay.updateMany({
      // Unchanged since the figures were worked out.
      where: { id: row.id, status: "DRAFT", ...(working.finalPay ? { updatedAt: working.finalPay.updatedAt } : {}) },
      data: { status: "SENT", figures: working.figures as unknown as Prisma.InputJsonValue, sentByUserId: actor.userId, sentAt: new Date(), returnedAt: null, returnedByUserId: null, returnedReason: null, approvedAt: null, approvedByUserId: null },
    });
    assertClaimed(claimed, "Someone else changed this final pay while you were working. Refresh the page, then send it.");
    await audit(tx, actor, row.id, `Sent the final pay of ${working.name} for approval: ${money(working.figures!.netPay)}.`, { netPay: working.figures!.netPay });
  });
  return ok("Sent. Another payroll person approves it.");
}

/** Back to deciding: by payroll before or after approval, or sent back by the approver with a reason. */
export async function returnFinalPay(actor: FinalPayActor, caseId: string, input: { reason: string | null; asApprover: boolean }): Promise<FinalPayResult> {
  const working = await workOutFinalPay(actor.organizationId, caseId);
  if (!working?.finalPay) return refuse(GONE);
  const problem = input.asApprover ? await finalPayApproverProblem(actor, working) : preparerProblem(actor, working);
  if (problem) return refuse(problem);
  const reason = input.reason?.trim().slice(0, 500) || null;
  if (input.asApprover && !reason) return refuse("Say what should change.");
  const from = input.asApprover ? ["SENT"] : ["SENT", "APPROVED"];
  if (!from.includes(working.status)) return refuse("This final pay has moved on. Refresh the page to see where it is.");
  return reopen(actor, working, {
    to: "DRAFT",
    from,
    description: input.asApprover ? `Sent back the final pay of ${working.name}: ${reason}` : `Took back the final pay of ${working.name} to change it.`,
    data: input.asApprover ? { returnedAt: new Date(), returnedByUserId: actor.userId, returnedReason: reason } : {},
    message: input.asApprover ? `Sent back to payroll.` : "You can change it now.",
  });
}

export async function undoFinalPayApproval(actor: FinalPayActor, caseId: string): Promise<FinalPayResult> {
  const working = await workOutFinalPay(actor.organizationId, caseId);
  if (!working?.finalPay) return refuse(GONE);
  if (working.status !== "APPROVED") return refuse("This final pay is not approved. Refresh the page to see where it is.");
  if (working.finalPay.approvedByUserId !== actor.userId) return refuse("Only the person who approved it can undo that. Payroll can take it back to change it.");
  return reopen(actor, working, { to: "SENT", from: ["APPROVED"], description: `Undid the approval of the final pay of ${working.name}.`, data: {}, message: "Approval undone. It is waiting again." });
}

async function reopen(
  actor: FinalPayActor,
  working: FinalPayWorking,
  input: { to: "DRAFT" | "SENT"; from: string[]; description: string; data: Prisma.FinalPayUpdateManyMutationInput; message: string },
): Promise<FinalPayResult> {
  const id = working.finalPay!.id;
  const payRunId = working.finalPay!.payRunId;
  await prisma.$transaction(async (tx) => {
    if (payRunId) await lockAdvisoryXact(tx, "pay-run", payRunId);
    await lockAdvisoryXact(tx, "final-pay", working.caseId);
    const row = await tx.finalPay.findUnique({ where: { id }, include: { payRun: { select: { status: true, runNumber: true } } } });
    if (!row || !input.from.includes(row.status)) throw new ConcurrentChangeError("Someone else changed this final pay. Refresh the page.");
    if (row.payRun && row.payRun.status !== "DRAFT") {
      throw new ConcurrentChangeError(
        OPEN_RUN.includes(row.payRun.status)
          ? `Pay run ${row.payRun.runNumber} is already approved with this in it. Calculate that pay run again to unlock it, then come back.`
          : `Pay run ${row.payRun.runNumber} was already posted with this in it.`,
      );
    }
    await takeFinalPayOffRun(tx, row);
    if (row.status === "APPROVED" && working.gratuity) {
      // Approved here, so it goes back with it. A gratuity approved on its own page stays.
      await unapproveFinalPayGratuity(tx, row);
    }
    await tx.finalPay.update({ where: { id }, data: { status: input.to, approvedAt: null, approvedByUserId: null, ...input.data } });
    await audit(tx, actor, id, input.description);
  });
  if (payRunId) await refreshPayslip(payRunId, working.employeeId);
  return ok(input.message);
}

export async function approveFinalPay(actor: FinalPayActor, caseId: string): Promise<FinalPayResult> {
  const working = await workOutFinalPay(actor.organizationId, caseId);
  if (!working?.finalPay || !working.figures) return refuse(GONE);
  const problem = await finalPayApproverProblem(actor, working);
  if (problem) return refuse(problem);
  if (working.status !== "SENT") return refuse("This final pay is not waiting for approval. Refresh the page to see where it is.");
  if (working.paidOn) return refuse(`${working.month!.name} was already paid on ${working.paidOn.runNumber}. Send this back to payroll.`);
  if (working.problems.length > 0) return refuse(working.problems[0]!);
  if (working.change) return refuse(`A figure changed after this was sent: ${working.change}. Send it back so payroll can check it and send it again.`);

  const approvedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "final-pay", caseId);
    const claimed = await tx.finalPay.updateMany({
      where: { id: working.finalPay!.id, status: "SENT", updatedAt: working.finalPay!.updatedAt },
      data: { status: "APPROVED", approvedByUserId: actor.userId, approvedAt },
    });
    assertClaimed(claimed, "Someone else changed this final pay while you were looking at it. Refresh the page.");
    const saved = working.gratuity?.included ? working.gratuity.saved : null;
    if (saved) {
      // Only the amount shown here: an undo or a new sum at the same moment stops this.
      const where = { id: saved.id, status: saved.status as "CALCULATED" | "ESTIMATED" | "APPROVED", updatedAt: saved.updatedAt };
      const waiting = saved.status === "CALCULATED" || saved.status === "ESTIMATED";
      assertClaimed(
        waiting
          ? await tx.employeeGratuitySettlement.updateMany({ where, data: { status: "APPROVED", approvedAt, approvedByUserId: actor.userId } })
          : { count: await tx.employeeGratuitySettlement.count({ where }) },
        "Someone else changed the gratuity while you were looking at it. Refresh the page.",
      );
    }
    await audit(tx, actor, working.finalPay!.id, `Approved the final pay of ${working.name}: ${money(working.figures!.netPay)}.`, { netPay: working.figures!.netPay });
  });

  const run = working.run;
  if (run?.status === "DRAFT") {
    await putApprovedFinalPaysOn(run.id);
    return ok(`Approved. It goes out with the ${working.month!.name} pay run.`);
  }
  return ok(run ? `Approved. Pay run ${run.runNumber} is locked: calculate it again so this goes in.` : `Approved. It goes in when the ${working.month!.name} pay run is made.`);
}

/** Adds every approved final pay to a draft run and works those payslips out again. */
export async function putApprovedFinalPaysOn(payRunId: string): Promise<number> {
  const run = await prisma.payRun.findUnique({ where: { id: payRunId }, select: { id: true, runKind: true, payrollPeriod: { select: { periodStart: true, periodEnd: true } } } });
  if (!run) return 0;
  const people = await placeFinalPaysOnRun(run);
  for (const employeeId of people) await refreshPayslip(payRunId, employeeId);
  return people.length;
}

async function refreshPayslip(payRunId: string, employeeId: string): Promise<void> {
  const run = await prisma.payRun.findUnique({
    where: { id: payRunId },
    select: {
      id: true, organizationId: true, status: true, runKind: true, payrollPeriod: { select: { periodStart: true, periodEnd: true } },
      payslips: {
        select: {
          id: true, status: true, employeeId: true, employeeNumber: true, employeeName: true, grossPay: true, totalDeductions: true, netPay: true,
          lineItems: { select: { lineType: true, code: true, label: true, amount: true, isTaxable: true, notes: true } },
        },
      },
    },
  });
  const slip = run?.payslips.find((row) => row.employeeId === employeeId && row.status === "DRAFT");
  if (!run || !slip || run.status !== "DRAFT") return;
  const result = await rebuildDraftPayslipFromLineItems({ payRun: run, payslip: slip, siblingPayslips: run.payslips });
  // Calculating the run (always done at approval) picks it up, so this never fails the step itself.
  if (!result.ok) console.error("[final-pay] payslip not worked out again:", result.message);
}

export type FinalPayOnRun = { employeeId: string; name: string; caseId: string; state: "DECIDE" | "WAITING" | "CHANGED"; detail: string | null };

/** Leavers on a pay run whose final pay is not approved, or no longer matches what was approved. */
export async function listFinalPaysToCheck(payRunId: string): Promise<FinalPayOnRun[]> {
  const run = await prisma.payRun.findUnique({
    where: { id: payRunId },
    select: { organizationId: true, runKind: true, payrollPeriod: { select: { periodStart: true, periodEnd: true } }, payslips: { where: { status: { not: "EXCLUDED" } }, select: { employeeId: true } } },
  });
  if (!run || run.runKind === "CORRECTION" || run.payslips.length === 0) return [];
  const from = iso(run.payrollPeriod.periodStart);
  const to = iso(run.payrollPeriod.periodEnd);
  const exits = await prisma.employeeOffboardingCase.findMany({
    where: {
      organizationId: run.organizationId,
      employeeId: { in: run.payslips.map((slip) => slip.employeeId) },
      status: { not: "CANCELLED" },
      OR: [{ finalPay: { payRunId } }, { lastWorkingDate: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } }],
    },
    select: {
      id: true, employeeId: true, lastWorkingDate: true,
      tasks: { where: { code: "FINAL_PAY_CHECK" }, select: { status: true } },
      finalPay: { select: { status: true, figures: true, payRunId: true } },
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
    },
  });
  if (exits.length === 0) return [];
  const slips = new Map(
    (await prisma.payslip.findMany({ where: { payRunId, employeeId: { in: exits.map((exit) => exit.employeeId) } }, select: { employeeId: true, snapshot: true } })).map((slip) => [slip.employeeId, slip.snapshot]),
  );
  return exits.flatMap((exit): FinalPayOnRun[] => {
    const status = exit.finalPay?.status ?? "DRAFT";
    if (status === "PAID") return [];
    const row = { employeeId: exit.employeeId, caseId: exit.id, name: `${exit.employee.preferredName ?? exit.employee.firstName} ${exit.employee.lastName}`.trim() };
    if (status === "SENT") return [{ ...row, state: "WAITING", detail: null }];
    if (status === "APPROVED") {
      const lastDay = exit.lastWorkingDate ? iso(exit.lastWorkingDate) : null;
      if (!lastDay || lastDay < from || lastDay > to) return [{ ...row, state: "CHANGED", detail: "their last working day moved to another month" }];
      const payslip = parsePayslipSnapshot(slips.get(exit.employeeId))?.payslip;
      const change = payslip ? finalPayChange(parseFinalPayFigures(exit.finalPay!.figures), toFinalPayFigures(payslip)) : null;
      return change ? [{ ...row, state: "CHANGED", detail: change }] : [];
    }
    // Settled another way (finished by hand before this page existed).
    if (exit.tasks.length > 0 && exit.tasks.every((task) => task.status === "COMPLETED" || task.status === "SKIPPED")) return [];
    return [{ ...row, state: "DECIDE", detail: null }];
  });
}

/** Why a pay run can't be approved or posted yet because of a final pay, or null. */
export async function finalPayHold(payRunId: string): Promise<string | null> {
  const held = (await listFinalPaysToCheck(payRunId)).filter((row) => row.state !== "DECIDE");
  if (held.length === 0) return null;
  return held
    .map((row) =>
      row.state === "WAITING"
        ? `The final pay of ${row.name} is waiting for approval. Approve it, or leave them out of this run.`
        : `The final pay of ${row.name} changed after it was approved (${row.detail}). Take it back, send it again and have it approved, or leave them out of this run.`,
    )
    .join("\n");
}

/** After a run is posted: the leaving task of everybody whose final pay it carried closes. */
export async function finishFinalPaysForPayRun(payRunId: string, actorUserId: string | null): Promise<string[]> {
  const paid = await prisma.finalPay.findMany({
    where: { payRunId, status: "PAID" },
    select: { id: true, employeeId: true, payRun: { select: { runNumber: true } }, offboardingCase: { select: { tasks: { where: { code: "FINAL_PAY_CHECK", status: { in: ["PENDING", "IN_PROGRESS", "BLOCKED"] } }, select: { id: true } } } } },
  });
  for (const row of paid) {
    for (const task of row.offboardingCase.tasks) {
      await completeOffboardingTask({ taskId: task.id, completedByUserId: actorUserId, relatedEntityType: "FinalPay", relatedEntityId: row.id, notes: `Auto-completed: final pay went out with pay run ${row.payRun?.runNumber ?? ""}.` });
    }
  }
  return paid.map((row) => row.employeeId);
}

/** The month was already paid, and payroll says nothing more is owed. */
export async function finishWithoutFinalPay(actor: FinalPayActor, caseId: string): Promise<FinalPayResult> {
  const working = await workOutFinalPay(actor.organizationId, caseId);
  if (!working) return refuse(GONE);
  const problem = preparerProblem(actor, working);
  if (problem) return refuse(problem);
  if (!working.paidOn || working.status === "PAID") return refuse("This is only for somebody whose last month was already paid.");
  if (!working.task || !["PENDING", "IN_PROGRESS", "BLOCKED"].includes(working.task.status)) return refuse("The leaving task is already closed.");
  await completeOffboardingTask({ taskId: working.task.id, completedByUserId: actor.userId, notes: `${working.month!.name} was already paid on pay run ${working.paidOn.runNumber}. Nothing more is owed.` });
  return ok("Finished. The leaving task is closed.");
}
