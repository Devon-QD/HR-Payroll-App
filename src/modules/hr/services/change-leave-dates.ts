/**
 * New dates on leave that is already approved: the days go back to the balance,
 * the new days are taken from it, and the calendar days follow. Used by an agreed
 * change of dates and by a confirmed early return.
 */
import { Prisma } from "@/generated/prisma/client";
import type { ValidatedContractLeaveRequest } from "@/src/modules/hr/services/validate-contract-leave-request";
import { settleLeaveBalance, type SettledLeave } from "@/src/modules/hr/services/settle-leave-balance";
import { refuseLeaveClashInTransaction } from "@/src/modules/hr/services/leave-day-clash";

/** The new dates share a day with the person's other leave; the message says which. */
export class LeaveDaysTakenError extends Error {}

export type LeaveWithDates = SettledLeave & { linkedLeaveTypeId: string | null; endDate: Date; status: Prisma.LeaveRequestUncheckedCreateInput["status"] };
export type NewLeaveDates = Pick<ValidatedContractLeaveRequest, "leaveBalanceId" | "requestedQuantity" | "vacationSliceQuantity" | "vacationLeaveBalanceId" | "linkedLeaveTypeId" | "ownBalanceQuantity" | "days"> & { /** Sick days past the balance for the new dates (null = none). */ extendedQuantity: Prisma.Decimal | null; extendedFrom: Date | null } & { startDate: Date; endDate: Date; /** The leave rules check for the new dates; null keeps the saved one. */ evaluation?: unknown };

/** Throws when the leave is no longer as it was read. */
export async function applyLeaveDates(tx: Prisma.TransactionClient, leave: LeaveWithDates, to: NewLeaveDates, by: { actorUserId: string; now: Date; because: string; /** The return stands, or has to be confirmed again. */ clearReturn: boolean }): Promise<void> {
  // Never onto a day the person already has other leave on.
  const clash = await refuseLeaveClashInTransaction(tx, { employeeId: leave.employeeId, exceptRequestId: leave.id, startDate: to.startDate, endDate: to.endDate });
  if (clash) throw new LeaveDaysTakenError(clash);
  await settleLeaveBalance(tx, leave, { movement: "cancelTaken", actorUserId: by.actorUserId, now: by.now, because: by.because });
  const moved = await tx.leaveRequest.updateMany({
    where: { id: leave.id, status: leave.status, startDate: leave.startDate, endDate: leave.endDate, requestedQuantity: leave.requestedQuantity },
    data: { startDate: to.startDate, endDate: to.endDate, requestedQuantity: to.requestedQuantity, extendedQuantity: to.extendedQuantity, extendedFrom: to.extendedFrom, leaveBalanceId: to.leaveBalanceId, vacationSliceQuantity: to.vacationSliceQuantity, linkedLeaveTypeId: to.linkedLeaveTypeId, ownBalanceQuantity: to.ownBalanceQuantity, ...(to.evaluation ? { evaluation: to.evaluation as Prisma.InputJsonValue } : {}), ...(by.clearReturn ? { returnConfirmedAt: null, returnConfirmedByUserId: null } : {}) },
  });
  if (moved.count !== 1) throw new Error("The leave changed since this was asked for.");
  await settleLeaveBalance(
    tx,
    { ...leave, startDate: to.startDate, requestedQuantity: to.requestedQuantity, extendedQuantity: to.extendedQuantity, leaveBalanceId: to.leaveBalanceId, vacationSliceQuantity: to.vacationSliceQuantity, ownBalanceQuantity: to.ownBalanceQuantity },
    { movement: "takeDirect", actorUserId: by.actorUserId, now: by.now, because: by.because, vacationLeaveBalanceId: to.vacationLeaveBalanceId },
  );
  await tx.leaveRequestDay.deleteMany({ where: { leaveRequestId: leave.id } });
  await tx.leaveRequestDay.createMany({ data: to.days.map((d) => ({ leaveRequestId: leave.id, leaveDate: d.leaveDate, quantity: d.quantity, isWorkingDay: d.isWorkingDay, isPublicHoliday: d.isPublicHoliday, portion: d.portion ?? null })) });
}
