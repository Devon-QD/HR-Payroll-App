/**
 * Moves the reserved (or taken) days when a leave request is settled by the
 * governance engine. Same arithmetic, ledger and concurrency check as the
 * earlier leave actions.
 */
import { LeaveBalanceTransactionType, Prisma } from "@/generated/prisma/client";
import { applyLeaveApprove, applyLeaveRelease } from "@/src/modules/hr/lib/leave-balance-math";
import { applyVacationSliceBalanceMovement } from "@/src/modules/hr/services/apply-vacation-slice-movement";

export type SettledLeave = {
  id: string;
  organizationId: string;
  employeeId: string;
  contractId: string;
  leaveTypeId: string;
  leaveBalanceId: string | null;
  requestNumber: string | null;
  startDate: Date;
  requestedQuantity: Prisma.Decimal;
  vacationSliceQuantity: Prisma.Decimal | null;
};

export async function settleLeaveBalance(
  tx: Prisma.TransactionClient,
  request: SettledLeave,
  input: { movement: "approve" | "release"; actorUserId: string; now: Date; because: string },
): Promise<void> {
  const taken = input.movement === "approve";
  const label = request.requestNumber ? ` ${request.requestNumber}` : "";
  const effectiveDate = taken ? request.startDate : input.now;
  if (request.leaveBalanceId) {
    const balance = await tx.employeeLeaveBalance.findUnique({
      where: { id: request.leaveBalanceId },
      select: { id: true, reserved: true, taken: true, availableBalance: true },
    });
    if (!balance) throw new Error("The leave balance for this request no longer exists.");
    const next = (taken ? applyLeaveApprove : applyLeaveRelease)(
      { reserved: balance.reserved.toString(), taken: balance.taken.toString(), availableBalance: balance.availableBalance.toString() },
      request.requestedQuantity.toString(),
    );
    const moved = await tx.employeeLeaveBalance.updateMany({
      where: { id: balance.id, reserved: balance.reserved, taken: balance.taken, availableBalance: balance.availableBalance },
      data: {
        reserved: new Prisma.Decimal(next.reserved),
        taken: new Prisma.Decimal(next.taken),
        availableBalance: new Prisma.Decimal(next.availableBalance),
        lastCalculatedAt: input.now,
      },
    });
    if (moved.count !== 1) throw new Error("Leave balance changed concurrently. Refresh and try again.");
    await tx.leaveBalanceTransaction.create({
      data: {
        employeeId: request.employeeId,
        contractId: request.contractId,
        leaveTypeId: request.leaveTypeId,
        leaveBalanceId: balance.id,
        transactionType: taken ? LeaveBalanceTransactionType.LEAVE_TAKEN : LeaveBalanceTransactionType.REQUEST_RELEASED,
        quantity: request.requestedQuantity,
        balanceBefore: balance.availableBalance,
        balanceAfter: new Prisma.Decimal(next.availableBalance),
        effectiveDate,
        referenceType: "LeaveRequest",
        referenceId: request.id,
        description: `${taken ? "Leave taken for" : "Released reserved leave for"} ${input.because} request${label}.`,
        createdByUserId: input.actorUserId,
      },
    });
  }
  await applyVacationSliceBalanceMovement({
    transaction: tx,
    movement: input.movement,
    vacationSliceQuantity: request.vacationSliceQuantity,
    employeeId: request.employeeId,
    contractId: request.contractId,
    organizationId: request.organizationId,
    leaveRequestId: request.id,
    requestNumber: request.requestNumber,
    actorUserId: input.actorUserId,
    effectiveDate,
    description: `${taken ? "Vacation slice taken for" : "Released vacation slice for"} ${input.because} personal leave request${label}.`,
  });
}
