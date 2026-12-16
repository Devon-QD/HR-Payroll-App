import type { Prisma } from "@/generated/prisma/client";
import { Prisma as PrismaNamespace } from "@/generated/prisma/client";
import { LEAVE_PAYOUT_REFERENCE_TYPE, type LeavePayoutMark } from "@/src/modules/payroll/lib/leave-payout";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

const quantityDecimal = (value: number) => new PrismaNamespace.Decimal(value.toFixed(2));

function isMark(value: unknown): value is LeavePayoutMark {
  if (typeof value !== "object" || value === null) return false;
  const mark = value as Record<string, unknown>;
  return typeof mark.balanceId === "string" && typeof mark.quantity === "number" && mark.quantity > 0;
}

/**
 * After a pay run posts: take the leave paid out on its payslips off each
 * leave balance, once. A balance already paid out is left alone, so a
 * correction or a second post never takes the days twice.
 */
export async function recordLeavePayoutsForPayRun(
  transaction: Prisma.TransactionClient,
  input: { payRunId: string; runNumber: string; postedAt: Date },
): Promise<{ recorded: number }> {
  const slips = await transaction.payslip.findMany({
    where: { payRunId: input.payRunId, status: "POSTED" },
    select: { id: true, snapshot: true },
  });
  let recorded = 0;
  for (const slip of slips) {
    const earnings = parsePayslipSnapshot(slip.snapshot)?.payslip.earnings ?? [];
    for (const line of earnings) {
      const mark = (line as { leavePayout?: unknown }).leavePayout;
      if (!isMark(mark)) continue;
      const done = await transaction.leaveBalanceTransaction.findFirst({
        where: { leaveBalanceId: mark.balanceId, referenceType: LEAVE_PAYOUT_REFERENCE_TYPE },
        select: { id: true },
      });
      if (done) continue;
      const balance = await transaction.employeeLeaveBalance.findUnique({
        where: { id: mark.balanceId },
        select: {
          id: true,
          employeeId: true,
          contractId: true,
          leaveTypeId: true,
          availableBalance: true,
          adjustments: true,
          leaveType: { select: { name: true } },
        },
      });
      if (!balance) continue;
      const before = Number(balance.availableBalance.toString());
      // The cycle close may already have taken it as lost; the ledger then
      // records the payout without going below zero.
      const after = Math.max(0, before - mark.quantity);
      await transaction.employeeLeaveBalance.update({
        where: { id: balance.id },
        data: {
          availableBalance: quantityDecimal(after),
          adjustments: quantityDecimal(Number(balance.adjustments.toString()) - (before - after)),
          lastCalculatedAt: input.postedAt,
        },
      });
      await transaction.leaveBalanceTransaction.create({
        data: {
          employeeId: balance.employeeId,
          contractId: balance.contractId,
          leaveTypeId: balance.leaveTypeId,
          leaveBalanceId: balance.id,
          transactionType: "ADJUSTMENT",
          quantity: quantityDecimal(-mark.quantity),
          balanceBefore: quantityDecimal(before),
          balanceAfter: quantityDecimal(after),
          effectiveDate: input.postedAt,
          referenceType: LEAVE_PAYOUT_REFERENCE_TYPE,
          referenceId: balance.id,
          description: `${balance.leaveType.name}: ${mark.quantity} ${mark.unit === "HOURS" ? "hours" : "days"} paid out on pay run ${input.runNumber}.`,
        },
      });
      recorded += 1;
    }
  }
  return { recorded };
}
