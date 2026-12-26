import type { Prisma } from "@/generated/prisma/client";
import { Prisma as PrismaNamespace } from "@/generated/prisma/client";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import { lockCase, recomputeCase } from "@/src/modules/hr/services/lifecycle-tasks";
import { LEAVE_PAYOUT_REFERENCE_TYPE, LEAVE_PAYOUT_UNDONE_REFERENCE_TYPE } from "@/src/modules/payroll/lib/leave-payout";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { settledMonth } from "@/src/modules/payroll/lib/posted-month";

export type RecurringTaken = { itemId: string; amount: number };

export type UndoneEffects = {
  recurring: RecurringTaken[];
  leavePayouts: number;
  backPay: number;
  nisBenefits: number;
  sickDays: number;
  expenseClaims: number;
  gratuities: number;
  finalPays: number;
};

type Run = {
  id: string;
  runNumber: string;
  runKind: "REGULAR" | "CORRECTION" | "OFF_CYCLE";
  posted: boolean;
  payrollPeriodId: string;
};

/**
 * Before a pay run is deleted: put back everything posting it changed outside
 * the run (loan balances, leave paid out, back pay and NIS benefit marks,
 * sick days settled, expense claims and gratuity), so the month can be paid
 * again without anything lost or taken twice. Same transaction as the delete.
 *
 * Refuses, before changing anything, when a later run depends on this one.
 */
export async function undoPayRunEffects(transaction: Prisma.TransactionClient, run: Run): Promise<UndoneEffects> {
  await refuseWhenDependedOn(transaction, run);
  const undone: UndoneEffects = { recurring: [], leavePayouts: 0, backPay: 0, nisBenefits: 0, sickDays: 0, expenseClaims: 0, gratuities: 0, finalPays: 0 };

  if (run.posted) {
    undone.recurring = await restoreRecurringBalances(transaction, run);
    undone.leavePayouts = await restoreLeavePayouts(transaction, run);
    undone.backPay = (await transaction.backPayDecision.updateMany({ where: { paidPayRunId: run.id }, data: { paidPayRunId: null, paidAt: null } })).count;
    undone.nisBenefits = (await transaction.nisBenefitOffset.updateMany({ where: { paidPayRunId: run.id }, data: { paidPayRunId: null, paidAt: null } })).count;
    undone.sickDays = (await transaction.sickPayCharge.deleteMany({ where: { payRunId: run.id } })).count;
    undone.expenseClaims = (
      await transaction.expenseClaim.updateMany({
        where: { payRunId: run.id, status: "PAID" },
        data: { status: "APPROVED", paidAt: null, payRunId: null, payrollLineItemId: null },
      })
    ).count;
  }
  undone.gratuities = await releaseGratuities(transaction, run);
  if (transaction.finalPay) undone.finalPays = await releaseFinalPays(transaction, run);
  return undone;
}

async function refuseWhenDependedOn(transaction: Prisma.TransactionClient, run: Run) {
  const followOns = await transaction.payRun.findMany({ where: { sourcePayRunId: run.id }, select: { runNumber: true }, orderBy: { createdAt: "asc" } });
  if (followOns.length > 0) {
    throw new ConcurrentChangeError(`${followOns.map((row) => row.runNumber).join(", ")} was worked out from ${run.runNumber}. Delete that first, then this one.`);
  }
  if (!run.posted) return;

  const slips = await transaction.payslip.findMany({ where: { payRunId: run.id, status: "POSTED" }, select: { employeeId: true } });
  const decided =
    run.runKind === "CORRECTION"
      ? null
      : await transaction.backPayDecision.findFirst({
          where: { payrollPeriodId: run.payrollPeriodId, employeeId: { in: slips.map((slip) => slip.employeeId) }, outcome: "NEXT_PAYSLIP", withdrawnAt: null },
          select: { paidPayRunId: true, employee: { select: { firstName: true, lastName: true } } },
        });
  if (decided) {
    const name = `${decided.employee.firstName} ${decided.employee.lastName}`;
    const paidOn = decided.paidPayRunId ? await transaction.payRun.findUnique({ where: { id: decided.paidPayRunId }, select: { runNumber: true } }) : null;
    throw new ConcurrentChangeError(
      paidOn
        ? `Back pay for this month was already paid to ${name} on ${paidOn.runNumber}. Delete ${paidOn.runNumber} first, or they would be paid twice.`
        : `Back pay for this month is waiting to go on ${name}'s next payslip. Take it back first, or they would be paid twice.`,
    );
  }

  const mine = await transaction.sickPayCharge.findMany({ where: { payRunId: run.id }, select: { leaveRequestId: true, day: true, createdAt: true } });
  if (mine.length === 0) return;
  const later = await transaction.sickPayCharge.findFirst({
    where: {
      payRunId: { not: run.id },
      createdAt: { gt: new Date(Math.max(...mine.map((row) => row.createdAt.getTime()))) },
      OR: mine.map((row) => ({ leaveRequestId: row.leaveRequestId, day: row.day })),
    },
    select: { payRunId: true },
  });
  if (!later) return;
  const other = await transaction.payRun.findUnique({ where: { id: later.payRunId }, select: { runNumber: true } });
  throw new ConcurrentChangeError(`Sick days on ${run.runNumber} were settled again on ${other?.runNumber ?? "a later run"}. Delete that run first.`);
}

async function restoreRecurringBalances(transaction: Prisma.TransactionClient, run: Run): Promise<RecurringTaken[]> {
  const taken = (await recordedTaken(transaction, run.id)) ?? (await takenFromPayslips(transaction, run));
  const restored: RecurringTaken[] = [];
  for (const { itemId, amount } of taken) {
    const item = await transaction.employeePayrollRecurringItem.findUnique({ where: { id: itemId }, select: { remainingBalance: true, isActive: true } });
    if (!item || item.remainingBalance == null || amount <= 0) continue;
    const before = Number(item.remainingBalance);
    await transaction.employeePayrollRecurringItem.update({
      where: { id: itemId },
      data: {
        remainingBalance: new PrismaNamespace.Decimal(roundToCents(before + amount)),
        // Paid off by this run: running again. Stopped by hand: stays stopped.
        ...(before <= 0 ? { isActive: true } : {}),
      },
    });
    restored.push({ itemId, amount });
  }
  return restored;
}

/** What posting recorded that it took (runs posted since this was kept). */
async function recordedTaken(transaction: Prisma.TransactionClient, payRunId: string): Promise<RecurringTaken[] | null> {
  const events = await transaction.auditEvent.findMany({
    where: { entityType: "PayRun", entityId: payRunId, action: "UPDATE" },
    orderBy: { createdAt: "desc" },
    select: { newValues: true },
  });
  for (const event of events) {
    const values = event.newValues as { status?: unknown; recurringTaken?: unknown } | null;
    if (values?.status !== "POSTED" || !Array.isArray(values.recurringTaken)) continue;
    return values.recurringTaken.filter(
      (row): row is RecurringTaken => typeof row?.itemId === "string" && typeof row?.amount === "number",
    );
  }
  return null;
}

/** Runs posted earlier: read what each payslip took, by the item's name. */
async function takenFromPayslips(transaction: Prisma.TransactionClient, run: Run): Promise<RecurringTaken[]> {
  if (run.runKind === "CORRECTION") return [];
  const slips = await transaction.payslip.findMany({
    where: { payRunId: run.id, status: "POSTED", ...(run.runKind === "OFF_CYCLE" ? { baseSalary: { gt: 0 } } : {}) },
    select: { employeeId: true, baseSalary: true, snapshot: true },
  });
  // An off-cycle payslip lowered loans only when it was the first for the month.
  const paidAlso =
    run.runKind === "OFF_CYCLE"
      ? await transaction.payslip.findMany({
          where: {
            payrollPeriodId: run.payrollPeriodId,
            payRunId: { not: run.id },
            employeeId: { in: slips.map((slip) => slip.employeeId) },
            status: "POSTED",
            baseSalary: { gt: 0 },
            payRun: { runKind: { in: ["REGULAR", "OFF_CYCLE"] } },
          },
          select: { employeeId: true },
        })
      : [];
  const alreadyLowered = new Set(paidAlso.map((slip) => slip.employeeId));
  const taken: RecurringTaken[] = [];
  for (const slip of slips) {
    const payslip = parsePayslipSnapshot(slip.snapshot)?.payslip;
    if (!payslip || alreadyLowered.has(slip.employeeId)) continue;
    const items = await transaction.employeePayrollRecurringItem.findMany({
      where: { employeeId: slip.employeeId, remainingBalance: { not: null } },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      select: { id: true, definition: { select: { name: true, kind: true } } },
    });
    const lines = settledMonth([{ runId: run.id, runNumber: run.runNumber, runKind: run.runKind, baseSalary: Number(slip.baseSalary), payslip, lines: [] }]).recurring;
    for (const line of lines) {
      const index = items.findIndex((item) => item.definition.name === line.label && item.definition.kind === line.kind);
      if (index < 0) continue;
      taken.push({ itemId: items.splice(index, 1)[0]!.id, amount: line.amount });
    }
  }
  return taken;
}

async function restoreLeavePayouts(transaction: Prisma.TransactionClient, run: Run): Promise<number> {
  const slips = await transaction.payslip.findMany({ where: { payRunId: run.id, status: "POSTED" }, select: { snapshot: true } });
  const balanceIds = slips.flatMap((slip) =>
    (parsePayslipSnapshot(slip.snapshot)?.payslip.earnings ?? []).flatMap((line) => {
      const id = (line as { leavePayout?: { balanceId?: unknown } }).leavePayout?.balanceId;
      return typeof id === "string" ? [id] : [];
    }),
  );
  if (balanceIds.length === 0) return 0;
  const rows = await transaction.leaveBalanceTransaction.findMany({
    where: { leaveBalanceId: { in: balanceIds }, referenceType: LEAVE_PAYOUT_REFERENCE_TYPE, description: { endsWith: ` paid out on pay run ${run.runNumber}.` } },
  });
  for (const row of rows) {
    const back = new PrismaNamespace.Decimal(row.balanceBefore ?? 0).minus(row.balanceAfter ?? 0);
    const balance = await transaction.employeeLeaveBalance.update({
      where: { id: row.leaveBalanceId! },
      data: { availableBalance: { increment: back }, adjustments: { increment: back } },
      select: { availableBalance: true },
    });
    // Both entries stay in the leave history, marked so the days can be paid out again.
    await transaction.leaveBalanceTransaction.update({ where: { id: row.id }, data: { referenceType: LEAVE_PAYOUT_UNDONE_REFERENCE_TYPE } });
    await transaction.leaveBalanceTransaction.create({
      data: {
        employeeId: row.employeeId,
        contractId: row.contractId,
        leaveTypeId: row.leaveTypeId,
        leaveBalanceId: row.leaveBalanceId,
        transactionType: "ADJUSTMENT",
        quantity: row.quantity.negated(),
        balanceBefore: balance.availableBalance.minus(back),
        balanceAfter: balance.availableBalance,
        effectiveDate: new Date(),
        referenceType: LEAVE_PAYOUT_UNDONE_REFERENCE_TYPE,
        referenceId: row.referenceId,
        description: `Put back: pay run ${run.runNumber}, which paid these out, was deleted.`,
      },
    });
  }
  return rows.length;
}

/** Gratuity on the run is approved and waiting to be paid again; its exit step opens again. */
async function releaseGratuities(transaction: Prisma.TransactionClient, run: Run): Promise<number> {
  const settlements = await transaction.employeeGratuitySettlement.findMany({ where: { payRunId: run.id, status: { in: ["SCHEDULED", "PAID"] } }, select: { id: true } });
  if (settlements.length === 0) return 0;
  const ids = settlements.map((row) => row.id);
  await transaction.employeeGratuitySettlement.updateMany({
    where: { id: { in: ids } },
    data: { status: "APPROVED", scheduledAt: null, paidAt: null, payRunId: null, payslipId: null },
  });
  await reopenFinalPayTasks(transaction, { type: "EmployeeGratuitySettlement", ids }, `Needed again: pay run ${run.runNumber}, which paid the gratuity, was deleted.`);
  return ids.length;
}

async function reopenFinalPayTasks(transaction: Prisma.TransactionClient, of: { type: string; ids: string[] }, notes: string): Promise<void> {
  // Final pay is often the last task, so posting also finished the exit. Money is
  // owed again, so that exit opens too, unless they have a newer one open.
  const finished = of.type === "FinalPay";
  const tasks = await transaction.employeeOffboardingTask.findMany({
    where: {
      code: "FINAL_PAY_CHECK",
      status: "COMPLETED",
      relatedEntityType: of.type,
      relatedEntityId: { in: of.ids },
      notes: { startsWith: "Auto-completed:" },
      case: { status: { in: finished ? ["OPEN", "CLEARED", "COMPLETED"] : ["OPEN", "CLEARED"] } },
    },
    select: { id: true, caseId: true, case: { select: { status: true, employeeId: true } } },
  });
  for (const task of tasks) {
    await lockCase(transaction, task.caseId);
    if (task.case.status === "COMPLETED") {
      const newer = await transaction.employeeOffboardingCase.count({ where: { employeeId: task.case.employeeId, status: { in: ["OPEN", "CLEARED"] } } });
      if (newer > 0) continue;
      await transaction.employeeOffboardingCase.update({ where: { id: task.caseId }, data: { status: "OPEN", completedAt: null } });
    }
    await transaction.employeeOffboardingTask.update({
      where: { id: task.id },
      data: { status: "PENDING", completedAt: null, completedByUserId: null, relatedEntityType: null, relatedEntityId: null, notes },
    });
    await recomputeCase(transaction, "offboarding", task.caseId);
  }
}

/** Final pay on the run is approved and waiting for a run again; its leaving task opens again. */
async function releaseFinalPays(transaction: Prisma.TransactionClient, run: Run): Promise<number> {
  const rows = await transaction.finalPay.findMany({ where: { payRunId: run.id }, select: { id: true } });
  if (rows.length === 0) return 0;
  const ids = rows.map((row) => row.id);
  await transaction.finalPay.updateMany({ where: { id: { in: ids } }, data: { status: "APPROVED", paidAt: null, payRunId: null, payslipId: null, placedLineIds: [] } });
  await reopenFinalPayTasks(transaction, { type: "FinalPay", ids }, `Needed again: pay run ${run.runNumber}, which paid it, was deleted.`);
  return ids.length;
}
