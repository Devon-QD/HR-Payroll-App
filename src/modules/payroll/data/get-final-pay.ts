/** What the final pay pages, the leaving page, To do and the statement show. */
import { prisma } from "@/lib/prisma";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { userNames } from "@/src/lib/user-names";
import { readExitAssets } from "@/src/modules/assets/services/exit-assets";
import { isOutstanding } from "@/src/modules/assets/lib/exit-assets";
import { isOnPayrollApproverRoute, payrollTwoPersonRule } from "@/src/modules/approvals/services/payroll-approval-guard";
import { EXIT_REASONS } from "@/src/modules/hr/lib/exit-reasons";
import { findBackPay } from "@/src/modules/payroll/data/get-back-pay";
import { finalPayRows, finalPayStateLabel, finalPaySteps, listWords, parseLoanChoices, toFinalPayFigures, type FinalPayRow, type FinalPayStatus } from "@/src/modules/payroll/lib/final-pay";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { finalPayApproverProblem, workOutFinalPay, type FinalPayWorking } from "@/src/modules/payroll/services/final-pay";
import { todayIsoDate } from "@/src/lib/today";

export type FinalPayViewer = { userId: string; employeeId: string | null; permissions: readonly string[] };
export type FinalPayCheck = { ok: boolean; title: string; detail: string };
export type FinalPayView = NonNullable<Awaited<ReturnType<typeof getFinalPayView>>>;

const iso = (value: Date) => value.toISOString().slice(0, 10);
const OPEN_TASK = ["PENDING", "IN_PROGRESS", "BLOCKED"];
/** "January 2027" as said in a sentence: "January". */
const monthWord = (name: string) => name.split(" ")[0]!;
const reasonWord: Record<string, string> = {
  RESIGNATION: "Resigned", RETIREMENT: "Retired", END_OF_CONTRACT: "Contract ended", TERMINATION: "Employment ended", REDUNDANCY: "Made redundant", TRANSFER: "Transferred", DEATH_IN_SERVICE: "Died in service",
};

function rowsOf(working: FinalPayWorking): { pay: FinalPayRow[]; off: FinalPayRow[] } | null {
  if (!working.figures || !working.lastDay) return null;
  const monthStart = `${working.lastDay.slice(0, 7)}-01`;
  const from = working.contract && working.contract.startDate > monthStart ? working.contract.startDate : monthStart;
  const { gratuity } = working;
  return finalPayRows({
    figures: working.figures,
    days: { from, to: working.lastDay },
    gratuity: gratuity && !gratuity.onOtherRun ? { how: gratuity.timeWorked?.how ?? null, choice: gratuity.choice, undecided: gratuity.early && !gratuity.choice && !working.paidOn } : null,
    // Once it is paid the payslip says what was taken.
    loans: working.paidOn ? [] : working.loans,
  });
}

export async function getFinalPayView(organizationId: string, caseId: string, viewer: FinalPayViewer) {
  const working = await workOutFinalPay(organizationId, caseId);
  // Nobody opens their own.
  if (!working || working.employeeId === viewer.employeeId) return null;
  const row = working.finalPay;
  const [names, checks, approverProblem] = await Promise.all([
    userNames([row?.sentByUserId, row?.approvedByUserId, row?.returnedByUserId]),
    otherChecks(organizationId, working),
    finalPayApproverProblem({ organizationId, ...viewer }, { employeeId: working.employeeId, finalPay: row }),
  ]);
  const canPrepare = viewer.permissions.includes("payroll.manage");
  const closed = !working.task || !OPEN_TASK.includes(working.task.status);
  const month = working.month ? monthWord(working.month.name) : null;
  const status = working.status;
  return {
    caseId: working.caseId, employeeId: working.employeeId, name: working.name, firstName: working.firstName, employeeNumber: working.employeeNumber,
    lastDay: working.lastDay, status, month,
    about: [reasonWord[working.reasonCode ?? ""] ?? EXIT_REASONS.find((reason) => reason.value === working.reasonCode)?.label ?? "Leaving", working.contract?.jobTitle ?? null] as const,
    chip: finalPayStateLabel({ status, left: working.left.length, changed: working.change != null }),
    left: working.left,
    steps: finalPaySteps({ status, left: working.left, month: month ?? "next", finished: status === "PAID" && closed }),
    gratuity: working.gratuity
      ? {
          early: working.gratuity.early, contractEnd: working.gratuity.contractEnd, choice: working.gratuity.choice, elsewhere: working.gratuity.settledElsewhere,
          timeWorked: working.gratuity.timeWorked,
        }
      : null,
    loans: working.loans,
    extraLines: working.extraLines,
    rows: rowsOf(working),
    totals: working.figures ? { gross: working.figures.grossPay, deductions: working.figures.totalDeductions, net: working.figures.netPay } : null,
    problems: status === "PAID" ? [] : working.problems,
    change: working.change,
    checks,
    run: working.run,
    paidOn: working.paidOn ? { payRunId: working.paidOn.payRunId, payslipId: working.paidOn.payslipId, runNumber: working.paidOn.runNumber, at: working.paidOn.at?.toISOString() ?? null } : null,
    taskOpen: !closed,
    sentBy: row?.sentByUserId ? (names.get(row.sentByUserId) ?? "a former user") : null,
    sentAt: row?.sentAt?.toISOString() ?? null,
    approvedBy: row?.approvedByUserId ? (names.get(row.approvedByUserId) ?? "a former user") : null,
    returned: row?.returnedAt && status === "DRAFT" ? { by: names.get(row.returnedByUserId ?? "") ?? "a former user", reason: row.returnedReason ?? "" } : null,
    did: didSteps(names, [
      { action: "Sent", userId: status === "DRAFT" ? null : row?.sentByUserId, at: status === "DRAFT" ? null : row?.sentAt },
      { action: "Approved", userId: row?.approvedByUserId, at: row?.approvedAt },
    ]) satisfies DidStep[],
    canPrepare,
    canApprove: status === "SENT" && approverProblem == null,
    canUndo: status === "APPROVED" && row?.approvedByUserId === viewer.userId && working.run?.status !== "APPROVED" && approverProblem == null,
    canTakeBack: canPrepare && (status === "SENT" || (status === "APPROVED" && !(working.run?.onRun && working.run.status === "APPROVED"))),
  };
}

/** Things worth knowing that never hold it up. */
async function otherChecks(organizationId: string, working: FinalPayWorking): Promise<FinalPayCheck[]> {
  const { employeeId, caseId, firstName } = working;
  if (working.status === "PAID") return [];
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);
  const [exit, bank, leave, owed] = await Promise.all([
    prisma.employeeOffboardingCase.findUnique({ where: { id: caseId }, select: { id: true, organizationId: true, employeeId: true, openedAt: true } }),
    prisma.employeeBankAccount.findFirst({
      where: { employeeId, organizationId, isActive: true, isPayrollEnabled: true },
      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
      select: { bankName: true, accountNumberLastFour: true, updatedAt: true },
    }),
    prisma.leaveRequest.count({ where: { organizationId, employeeId, status: { in: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] } } }),
    findBackPay(prisma, organizationId, [employeeId]),
  ]);
  const back = exit ? (await readExitAssets(prisma, exit)).filter((item) => isOutstanding(item.state)) : [];
  const months = owed.filter((month) => month.verdict.state === "OWED" || month.verdict.state === "BY_HAND").length;
  const changed = bank && bank.updatedAt > monthAgo;
  return [
    back.length === 0
      ? { ok: true, title: "All equipment is back", detail: "Nothing is still with them." }
      : {
          ok: false,
          title: back.length === 1 ? `${back[0]!.name} ${back[0]!.assetNumber} is not back yet` : `${back.length} items are not back yet`,
          detail: "This does not hold up final pay, and nothing is taken off for it.",
        },
    bank
      ? { ok: !changed, title: "Bank account on file", detail: `${bank.bankName}, ending ${bank.accountNumberLastFour}. ${changed ? `Changed on ${iso(bank.updatedAt)}: check with ${firstName} that it is right.` : "Not changed in the last 30 days."}` }
      : { ok: false, title: "No bank account on file", detail: "They would be paid by hand." },
    leave === 0 && months === 0
      ? { ok: true, title: "No leave requests or back pay waiting", detail: "Checked against leave and past pay runs." }
      : {
          ok: false,
          title: `Still waiting: ${listWords([...(leave ? [`${leave} leave ${leave === 1 ? "request" : "requests"}`] : []), ...(months ? [`back pay for ${months} ${months === 1 ? "month" : "months"}`] : [])])}`,
          detail: "Settle this first if it changes what they are paid.",
        },
  ];
}

/** Where every open final pay is, for the list, the leaving page and To do. Nothing is worked out here. */
async function finalPayRowsFor(where: { organizationId: string; caseId?: string; openOnly: boolean }) {
  const rows = await prisma.employeeOffboardingCase.findMany({
    where: {
      organizationId: where.organizationId,
      ...(where.caseId ? { id: where.caseId } : {}),
      status: { not: "CANCELLED" },
      ...(where.openOnly
        ? { OR: [{ finalPay: { status: { in: ["SENT", "APPROVED"] } } }, { status: { in: ["OPEN", "CLEARED"] as const }, tasks: { some: { code: "FINAL_PAY_CHECK", status: { in: ["PENDING", "IN_PROGRESS", "BLOCKED"] as const } } } }] }
        : { OR: [{ finalPay: { isNot: null } }, { tasks: { some: { code: "FINAL_PAY_CHECK" } } }] }),
    },
    orderBy: [{ lastWorkingDate: "desc" }],
    take: 200,
    select: {
      id: true, employeeId: true, lastWorkingDate: true, openedAt: true,
      employee: { select: { firstName: true, lastName: true, preferredName: true, employeeNumber: true } },
      tasks: { where: { code: "FINAL_PAY_CHECK" }, select: { id: true, status: true } },
      finalPay: { select: { status: true, sentAt: true, sentByUserId: true, returnedAt: true, approvedAt: true, updatedAt: true } },
    },
  });
  return rows.map((row) => ({
    caseId: row.id, employeeId: row.employeeId, employeeNumber: row.employee.employeeNumber,
    name: `${row.employee.preferredName ?? row.employee.firstName} ${row.employee.lastName}`.trim(),
    lastDay: row.lastWorkingDate ? iso(row.lastWorkingDate) : null,
    openedAt: row.openedAt,
    status: (row.finalPay?.status ?? "DRAFT") as FinalPayStatus,
    finalPay: row.finalPay,
    task: row.tasks[0] ?? null,
    settledAnotherWay: row.finalPay?.status !== "PAID" && row.tasks.length > 0 && row.tasks.every((task) => !OPEN_TASK.includes(task.status)),
  }));
}

export type FinalPayListRow = { caseId: string; name: string; employeeNumber: string; lastDay: string | null; state: string; tone: "warning" | "success" | "secondary" };

export async function listFinalPays(organizationId: string, viewer: FinalPayViewer): Promise<FinalPayListRow[]> {
  const rows = await finalPayRowsFor({ organizationId, openOnly: false });
  return rows
    .filter((row) => row.employeeId !== viewer.employeeId)
    .map((row) => ({
      caseId: row.caseId, name: row.name, employeeNumber: row.employeeNumber, lastDay: row.lastDay,
      state: row.settledAnotherWay ? "Settled another way" : { DRAFT: "To decide", SENT: "Waiting for approval", APPROVED: "Approved", PAID: "Paid" }[row.status],
      tone: row.settledAnotherWay ? ("secondary" as const) : row.status === "PAID" || row.status === "APPROVED" ? ("success" as const) : ("warning" as const),
    }));
}

export type FinalPayTodo = { caseId: string; employeeId: string; name: string; lastDay: string; at: string; ask: "DECIDE" | "APPROVE" | "WAITING"; sentBy: string | null; returned: boolean; taskId: string | null };

/** Days before the last day that deciding is asked for. */
const ASK_FROM_DAYS = 45;

export async function listFinalPayTodos(organizationId: string, viewer: FinalPayViewer): Promise<FinalPayTodo[]> {
  const canPrepare = viewer.permissions.includes("payroll.manage");
  const canSee = canPrepare || viewer.permissions.includes("payroll.view") || viewer.permissions.includes("payroll.setup");
  if (!canSee) return [];
  const rows = (await finalPayRowsFor({ organizationId, openOnly: true })).filter((row) => row.employeeId !== viewer.employeeId && row.lastDay);
  if (rows.length === 0) return [];
  const waiting = rows.some((row) => row.status === "SENT");
  const [names, onRoute, twoPerson] = await Promise.all([
    userNames(rows.map((row) => row.finalPay?.sentByUserId)),
    waiting ? isOnPayrollApproverRoute({ organizationId, processKey: "payroll:run", actor: { ...viewer, permissions: [...viewer.permissions] } }) : false,
    waiting ? payrollTwoPersonRule(organizationId) : true,
  ]);
  const soon = iso(new Date(Date.parse(`${todayIsoDate()}T00:00:00.000Z`) + ASK_FROM_DAYS * 86_400_000));
  return rows.flatMap((row): FinalPayTodo[] => {
    const base = {
      caseId: row.caseId, employeeId: row.employeeId, name: row.name, lastDay: row.lastDay!, taskId: row.task?.id ?? null,
      sentBy: row.finalPay?.sentByUserId ? (names.get(row.finalPay.sentByUserId) ?? null) : null, returned: row.status === "DRAFT" && row.finalPay?.returnedAt != null,
      at: (row.finalPay?.sentAt ?? row.finalPay?.returnedAt ?? row.openedAt).toISOString(),
    };
    if (row.status === "SENT") {
      const mine = row.finalPay?.sentByUserId === viewer.userId;
      if (onRoute && !(mine && twoPerson)) return [{ ...base, ask: "APPROVE" }];
      return mine ? [{ ...base, ask: "WAITING" }] : [];
    }
    if (row.status === "DRAFT" && canPrepare && !row.settledAnotherWay && row.lastDay! <= soon) return [{ ...base, ask: "DECIDE" }];
    return [];
  });
}

export type FinalPayCardView = { caseId: string; sentence: string; where: string; month: string | null; withWho: string; canOpen: boolean };

/** The leaving page's card: where it is, never an amount. */
export async function getFinalPayCard(organizationId: string, employeeId: string, viewer: FinalPayViewer): Promise<FinalPayCardView | null> {
  const exit = await prisma.employeeOffboardingCase.findFirst({
    where: { organizationId, employeeId, status: { not: "CANCELLED" } },
    orderBy: { openedAt: "desc" },
    select: { id: true },
  });
  if (!exit) return null;
  const working = await workOutFinalPay(organizationId, exit.id);
  if (!working || (!working.finalPay && !working.task)) return null;
  const { status, left } = working;
  const month = working.month ? monthWord(working.month.name) : null;
  const settled = status !== "PAID" && working.task != null && !OPEN_TASK.includes(working.task.status);
  const canOpen = viewer.employeeId !== employeeId && ["payroll.view", "payroll.setup", "payroll.manage"].some((code) => viewer.permissions.includes(code));
  const count = left.length;
  return {
    caseId: exit.id,
    canOpen,
    month,
    where: settled ? "Settled another way" : finalPayStateLabel({ status, left: count, changed: working.change != null }),
    withWho: status === "PAID" || settled ? "Nobody: it is finished" : status === "SENT" ? "Another payroll person" : "Payroll",
    sentence: settled
      ? "The final pay task was closed without using the final pay page."
      : status === "PAID"
        ? "Final pay has gone out."
        : status === "APPROVED"
          ? "Approved. It goes out with the pay run."
          : status === "SENT"
            ? "Payroll has decided. Another payroll person approves it next."
            : !working.lastDay
              ? "Payroll needs a last working day first."
              : count > 0
                ? `Payroll has ${count} ${count === 1 ? "thing" : "things"} to decide: ${listWords(left.map((name) => (name === "gratuity" ? name : `the ${name}`)))}.`
                : "Everything is decided. Payroll sends it for approval next.",
  };
}

export type FinalPayStatementView = NonNullable<Awaited<ReturnType<typeof getFinalPayStatement>>>;

/** The leaver's statement, from the posted payslip. Only once it is paid. */
export async function getFinalPayStatement(organizationId: string, of: { caseId: string } | { employeeId: string }) {
  const row = await prisma.finalPay.findFirst({
    where: { organizationId, status: "PAID", ...("caseId" in of ? { offboardingCaseId: of.caseId } : { employeeId: of.employeeId }) },
    orderBy: { paidAt: "desc" },
    include: {
      organization: { select: { name: true, legalName: true } },
      employee: { select: { firstName: true, lastName: true, hireDate: true } },
      offboardingCase: { select: { lastWorkingDate: true } },
      payRun: { select: { runNumber: true, postedAt: true } },
      payslip: { select: { snapshot: true, releasedAt: true, employeeName: true } },
    },
  });
  const payslip = parsePayslipSnapshot(row?.payslip?.snapshot)?.payslip;
  if (!row || !payslip || !row.offboardingCase.lastWorkingDate) return null;
  const lastDay = iso(row.offboardingCase.lastWorkingDate);
  const [contract, names] = await Promise.all([
    prisma.employmentContract.findFirst({
      where: { employeeId: row.employeeId, startDate: { lte: row.offboardingCase.lastWorkingDate }, status: { in: ["ACTIVE", "TERMINATED", "EXPIRED"] } },
      orderBy: { startDate: "desc" },
      select: { jobTitle: true, startDate: true, gratuitySettlement: { select: { ratePercent: true, serviceYears: true, contractMonths: true, formulaKind: true } } },
    }),
    userNames([row.sentByUserId, row.approvedByUserId]),
  ]);
  const chosen = parseLoanChoices(row.loanChoices);
  const items = await prisma.employeePayrollRecurringItem.findMany({
    where: { id: { in: chosen.map((choice) => choice.itemId) } },
    select: { id: true, remainingBalance: true, definition: { select: { name: true } } },
  });
  const monthStart = `${lastDay.slice(0, 7)}-01`;
  const contractStart = contract ? iso(contract.startDate) : monthStart;
  const settlement = contract?.gratuitySettlement;
  const { pay, off } = finalPayRows({
    figures: toFinalPayFigures(payslip),
    days: { from: contractStart > monthStart ? contractStart : monthStart, to: lastDay },
    gratuity: settlement
      ? { choice: null, undecided: false, how: settlement.formulaKind === "PCT_OF_TERM_EARNINGS" ? `${settlement.serviceYears != null ? Math.round(Number(settlement.serviceYears) * 1200) / 100 : settlement.contractMonths} months at ${Number(settlement.ratePercent)}%` : null }
      : null,
    loans: [],
  });
  const cleared = new Set(items.filter((item) => item.remainingBalance != null && Number(item.remainingBalance) <= 0).map((item) => item.definition.name));
  return {
    employeeId: row.employeeId,
    released: row.payslip!.releasedAt != null,
    organization: row.organization.legalName ?? row.organization.name,
    paidOn: (row.payRun?.postedAt ?? row.paidAt)?.toISOString() ?? null,
    runNumber: row.payRun?.runNumber ?? "",
    name: `${row.employee.firstName} ${row.employee.lastName}`.trim(),
    from: row.employee.hireDate ? iso(row.employee.hireDate) : contractStart,
    to: lastDay,
    job: contract?.jobTitle ?? null,
    pay: pay.map((line) => ({ ...line, name: line.name === "Gratuity" && line.how ? `Gratuity, ${line.how}` : line.name })),
    off: off.map((line) => (cleared.has(line.name) ? { ...line, name: `${line.name}, now fully paid` } : line)),
    totals: { gross: payslip.grossPay, deductions: payslip.totalDeductions, net: payslip.netPay },
    banks: (payslip.bankDistribution ?? []).filter((line) => line.amount > 0).map((line) => ({ name: line.bankName, ending: line.accountNumberMasked.replace(/\D/g, "").slice(-4), amount: line.amount })),
    taxYear: lastDay.slice(0, 4),
    sentBy: row.sentByUserId ? (names.get(row.sentByUserId) ?? "a former user") : null,
    approvedBy: row.approvedByUserId ? (names.get(row.approvedByUserId) ?? "a former user") : null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
  };
}

