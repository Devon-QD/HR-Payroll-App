/**
 * Moves the reserved (or taken) days when a leave request is settled by the
 * governance engine. Same arithmetic, ledger and concurrency check as the
 * earlier leave actions.
 */
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { LeaveBalanceTransactionType, Prisma } from "@/generated/prisma/client";
import { applyLeaveApprove, applyLeaveCancelTaken, applyLeaveRelease, applyLeaveTakeDirect } from "@/src/modules/hr/lib/leave-balance-math";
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
  /** Sick days past the balance (take nothing from it); null = none. */
  extendedQuantity: Prisma.Decimal | null;
  vacationSliceQuantity: Prisma.Decimal | null;
  /** Days from its own balance when the rest came from another leave; null = all. */
  ownBalanceQuantity: Prisma.Decimal | null;
};

const MOVE = {
  approve: { math: applyLeaveApprove, type: LeaveBalanceTransactionType.LEAVE_TAKEN, text: "Leave taken for", slice: "Vacation slice taken for" },
  release: { math: applyLeaveRelease, type: LeaveBalanceTransactionType.REQUEST_RELEASED, text: "Released reserved leave for", slice: "Released vacation slice for" },
  cancelTaken: { math: applyLeaveCancelTaken, type: LeaveBalanceTransactionType.REVERSAL, text: "Reversed taken leave for", slice: "Reversed vacation slice for" },
  takeDirect: { math: applyLeaveTakeDirect, type: LeaveBalanceTransactionType.LEAVE_TAKEN, text: "Leave taken for", slice: "Vacation slice taken for" },
} as const;

export async function settleLeaveBalance(
  tx: Prisma.TransactionClient,
  request: SettledLeave,
  input: { movement: keyof typeof MOVE; actorUserId: string; now: Date; because: string; vacationLeaveBalanceId?: string | null },
): Promise<void> {
  const move = MOVE[input.movement];
  const taken = input.movement === "approve" || input.movement === "takeDirect";
  const label = request.requestNumber ? ` ${request.requestNumber}` : "";
  const effectiveDate = taken ? request.startDate : input.now;
  if (request.leaveBalanceId) {
    const balance = await tx.employeeLeaveBalance.findUnique({
      where: { id: request.leaveBalanceId },
      select: { id: true, reserved: true, taken: true, availableBalance: true },
    });
    if (!balance) throw new Error("We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.");
    const next = move.math(
      { reserved: balance.reserved.toString(), taken: balance.taken.toString(), availableBalance: balance.availableBalance.toString() },
      balanceQuantity(request).toString(),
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
    if (moved.count !== 1) throw new Error("Someone else changed this leave balance at the same time. Refresh the page and try again.");
    await tx.leaveBalanceTransaction.create({
      data: {
        employeeId: request.employeeId,
        contractId: request.contractId,
        leaveTypeId: request.leaveTypeId,
        leaveBalanceId: balance.id,
        transactionType: move.type,
        quantity: balanceQuantity(request),
        balanceBefore: balance.availableBalance,
        balanceAfter: new Prisma.Decimal(next.availableBalance),
        effectiveDate,
        referenceType: "LeaveRequest",
        referenceId: request.id,
        description: `${move.text} ${input.because} request${label}.`,
        createdByUserId: input.actorUserId,
      },
    });
  }
  await applyVacationSliceBalanceMovement({
    transaction: tx,
    movement: input.movement,
    vacationSliceQuantity: request.vacationSliceQuantity,
    vacationLeaveBalanceId: input.vacationLeaveBalanceId,
    employeeId: request.employeeId,
    contractId: request.contractId,
    organizationId: request.organizationId,
    leaveRequestId: request.id,
    requestNumber: request.requestNumber,
    actorUserId: input.actorUserId,
    effectiveDate,
    description: `${move.slice} ${input.because} personal leave request${label}.`,
  });
}
