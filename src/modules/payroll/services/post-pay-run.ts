import type { Prisma } from "@/generated/prisma/client";
import { Prisma as PrismaNamespace } from "@/generated/prisma/client";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertClaimed, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  aggregateIncludedPayRunTotals,
  filterIncludedPayRunRows,
  type PayRunMembershipStatus,
} from "@/src/modules/payroll/lib/pay-run-membership";
import { settleGratuitiesForPayRun } from "@/src/modules/payroll/services/settle-gratuities";
import { decrementRecurringBalancesForPayRun } from "@/src/modules/payroll/services/recurring-payroll-balances";
import { recordLeavePayoutsForPayRun } from "@/src/modules/payroll/services/record-leave-payouts";
import { recordBackPayPaidForPayRun } from "@/src/modules/payroll/services/record-back-pay-paid";
import { recordNisBenefitTakenForPayRun } from "@/src/modules/payroll/services/record-nis-benefit-taken";
import { recordSickPayChargesForPayRun } from "@/src/modules/payroll/services/record-sick-pay-charges";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

type DecimalLike = { toString(): string };

export type PostPayRunServiceInput = {
  payRun: {
    id: string;
    runNumber: string;
    runKind?: "REGULAR" | "CORRECTION" | "OFF_CYCLE";
    payrollPeriodId: string;
    payrollPeriod: {
      name: string;
      periodStart?: Date;
      periodEnd?: Date;
    };
    payslips: Array<{
      status: PayRunMembershipStatus;
      employeeId?: string;
      grossPay: DecimalLike;
      totalDeductions: DecimalLike;
      netPay: DecimalLike;
    }>;
  };
  actorUserId: string;
  postedAt: Date;
  metadata: AuditRequestMetadata;
  /** Approval the poster validated; posting fails if it changed meanwhile. */
  expectedApprovedById?: string | null;
};

function decimalNumber(value: DecimalLike): number {
  return Number(value.toString());
}

/** Of these people, those this run gives their first full payslip for the period. */
async function firstFullPayslips(
  transaction: Prisma.TransactionClient,
  payRun: { id: string; payrollPeriodId: string },
  employeeIds: string[],
): Promise<string[]> {
  const full = await transaction.payslip.findMany({
    where: {
      payrollPeriodId: payRun.payrollPeriodId,
      employeeId: { in: employeeIds },
      status: "POSTED",
      // A slip for gratuity or a bonus alone carries no salary.
      baseSalary: { gt: 0 },
      payRun: { runKind: { in: ["REGULAR", "OFF_CYCLE"] } },
    },
    select: { employeeId: true, payRunId: true },
  });
  const here = new Set(full.filter((slip) => slip.payRunId === payRun.id).map((slip) => slip.employeeId));
  const before = new Set(full.filter((slip) => slip.payRunId !== payRun.id).map((slip) => slip.employeeId));
  return employeeIds.filter((id) => here.has(id) && !before.has(id));
}

/**
 * What recurring deductions actually took on this run's payslips, for people
 * whose deductions Pay rules limited (from the frozen snapshot).
 */
async function recurringTakenOnPayslips(
  transaction: Prisma.TransactionClient,
  payRunId: string,
  employeeIds: string[],
): Promise<Map<string, Record<string, number>>> {
  const result = new Map<string, Record<string, number>>();
  if (employeeIds.length === 0 || !transaction.payslip.findMany) return result;
  const slips = await transaction.payslip.findMany({
    where: { payRunId, employeeId: { in: employeeIds } },
    select: { employeeId: true, snapshot: true },
  });
  for (const slip of slips) {
    const taken = parsePayslipSnapshot(slip.snapshot)?.payslip.recurringTaken;
    if (taken && typeof taken === "object") result.set(slip.employeeId, taken);
  }
  return result;
}

/**
 * Freeze a draft pay run: mark slips POSTED, close the period, audit.
 * Also decrement balance-tracked recurring items that applied in the period,
 * once per person: on a REGULAR run, or on the OFF_CYCLE run that pays a month
 * they were never on.
 *
 * Single writer for posted snapshot immutability — draft calc paths
 * (`toPayslipCreateData` / `toPayslipRecalcUpdateData`) own column+JSON
 * dual-writes before this; post only flips status (and recurring balances)
 * and does not recompute payslip amounts.
 */
export async function postPayRunInTransaction(
  transaction: Prisma.TransactionClient,
  input: PostPayRunServiceInput,
): Promise<{ employeeCount: number; excludedCount: number }> {
  const includedPayslips = filterIncludedPayRunRows(input.payRun.payslips);
  const totals = aggregateIncludedPayRunTotals(
    input.payRun.payslips.map((slip) => ({
      status: slip.status,
      grossPay: decimalNumber(slip.grossPay),
      totalDeductions: decimalNumber(slip.totalDeductions),
      netPay: decimalNumber(slip.netPay),
    })),
  );
  const excludedCount = input.payRun.payslips.length - includedPayslips.length;

  await lockAdvisoryXact(transaction, "pay-run", input.payRun.id);

  // Claim APPROVED → POSTED first: a concurrent post blocks on this row and
  // then matches zero rows, so balances are never decremented twice.
  const claimed = await transaction.payRun.updateMany({
    where: {
      id: input.payRun.id,
      status: "APPROVED",
      ...(input.expectedApprovedById !== undefined
        ? { approvedById: input.expectedApprovedById }
        : {}),
    },
    data: {
      status: "POSTED",
      postedAt: input.postedAt,
      postedById: input.actorUserId,
      employeeCount: totals.employeeCount,
      totalGross: new PrismaNamespace.Decimal(totals.totalGross),
      totalDeductions: new PrismaNamespace.Decimal(totals.totalDeductions),
      totalNet: new PrismaNamespace.Decimal(totals.totalNet),
    },
  });
  assertClaimed(
    claimed,
    `Pay run ${input.payRun.runNumber} was already posted or changed by someone else. Refresh to see its current status.`,
  );

  await transaction.payslip.updateMany({
    where: {
      payRunId: input.payRun.id,
      status: "DRAFT",
    },
    data: { status: "POSTED" },
  });

  await transaction.payrollPeriod.update({
    where: { id: input.payRun.payrollPeriodId },
    data: { status: "CLOSED" },
  });

  // Kept in the audit entry below, so deleting the run can put it back.
  let recurringTaken: Array<{ itemId: string; amount: number }> = [];

  // Once per person and period. A CORRECTION only pays a difference.
  const runKind = input.payRun.runKind ?? "REGULAR";
  const periodStart = input.payRun.payrollPeriod.periodStart;
  const periodEnd = input.payRun.payrollPeriod.periodEnd;
  if (
    runKind !== "CORRECTION" &&
    periodStart != null &&
    periodEnd != null
  ) {
    let employeeIds = includedPayslips
      .map((slip) => slip.employeeId)
      .filter((id): id is string => Boolean(id));
    if (runKind === "OFF_CYCLE") {
      employeeIds = await firstFullPayslips(transaction, input.payRun, employeeIds);
    }
    ({ taken: recurringTaken } = await decrementRecurringBalancesForPayRun(transaction, {
      employeeIds,
      periodStart,
      periodEnd,
      takenByEmployee: await recurringTakenOnPayslips(transaction, input.payRun.id, employeeIds),
    }));
  }

  // Unused leave paid out on these payslips comes off the leave balances.
  if (transaction.leaveBalanceTransaction) {
    await recordLeavePayoutsForPayRun(transaction, {
      payRunId: input.payRun.id,
      runNumber: input.payRun.runNumber,
      postedAt: input.postedAt,
    });
  }

  // Extended sick days held back or settled on a regular run: recorded once,
  // so a later decision pays back or recovers only the difference.
  if (runKind === "REGULAR" && transaction.sickPayCharge) {
    const run = await transaction.payRun.findUnique({ where: { id: input.payRun.id }, select: { organizationId: true } });
    if (run) await recordSickPayChargesForPayRun(transaction, { payRunId: input.payRun.id, organizationId: run.organizationId });
  }

  // Back pay taxed when paid, carried by these payslips, is now paid.
  if (transaction.backPayDecision) {
    await recordBackPayPaidForPayRun(transaction, { payRunId: input.payRun.id, postedAt: input.postedAt });
    await recordNisBenefitTakenForPayRun(transaction, { payRunId: input.payRun.id, postedAt: input.postedAt });
  }

  // Expense claims on included payslips are now paid; claims on excluded
  // payslips go back to "waiting for payroll" for a later run.
  if (transaction.expenseClaim) {
    const paidEmployeeIds = includedPayslips
      .map((slip) => slip.employeeId)
      .filter((id): id is string => Boolean(id));
    await transaction.expenseClaim.updateMany({
      where: { payRunId: input.payRun.id, status: "IN_PAY_RUN", employeeId: { in: paidEmployeeIds } },
      data: { status: "PAID", paidAt: input.postedAt },
    });
    await transaction.expenseClaim.updateMany({
      where: { payRunId: input.payRun.id, status: "IN_PAY_RUN" },
      data: { status: "APPROVED", payRunId: null, payrollLineItemId: null },
    });
  }

  // Final pay this run carried is paid; the leaving task closes after this commits.
  if (transaction.finalPay) {
    await transaction.finalPay.updateMany({
      where: {
        payRunId: input.payRun.id,
        status: "APPROVED",
        employeeId: { in: includedPayslips.map((slip) => slip.employeeId).filter((id): id is string => Boolean(id)) },
      },
      data: { status: "PAID", paidAt: input.postedAt },
    });
    // Left out of the run, so not paid: still approved, and free to go on another.
    await transaction.finalPay.updateMany({
      where: { payRunId: input.payRun.id, status: "APPROVED" },
      data: { payRunId: null, payslipId: null, placedLineIds: [] },
    });
  }

  // Gratuity is paid only where an included payslip carries its line.
  if (transaction.employeeGratuitySettlement) {
    await settleGratuitiesForPayRun(transaction, {
      payRunId: input.payRun.id,
      runNumber: input.payRun.runNumber,
      postedAt: input.postedAt,
      actorUserId: input.actorUserId,
      metadata: input.metadata,
    });
  }

  await recordAuditEvent(transaction, {
    userId: input.actorUserId,
    moduleKey: "payroll",
    action: "UPDATE",
    entityType: "PayRun",
    entityId: input.payRun.id,
    description: `Posted pay run ${input.payRun.runNumber} for ${input.payRun.payrollPeriod.name} (${totals.employeeCount} employees${
      excludedCount > 0 ? `, ${excludedCount} excluded` : ""
    }). Amounts are frozen.`,
    oldValues: { status: "DRAFT" },
    newValues: {
      status: "POSTED",
      postedAt: input.postedAt.toISOString(),
      employeeCount: totals.employeeCount,
      excludedCount,
      recurringTaken,
    },
    ...input.metadata,
  });

  return {
    employeeCount: totals.employeeCount,
    excludedCount,
  };
}
