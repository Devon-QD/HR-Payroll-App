import { Prisma } from "@/generated/prisma/client";

/**
 * What a leave request holds or takes on its own balance: all its days, except
 * sick days past the balance under a sick leave policy (extendedQuantity,
 * step 3), which take nothing, and days that came from another leave because
 * its own were used up (ownBalanceQuantity is what is left for its own).
 * Every balance movement uses this.
 */
export function balanceQuantity(request: { requestedQuantity: Prisma.Decimal; extendedQuantity: Prisma.Decimal | null; ownBalanceQuantity: Prisma.Decimal | null }): Prisma.Decimal {
  if (request.ownBalanceQuantity) return request.ownBalanceQuantity;
  return request.extendedQuantity ? request.requestedQuantity.minus(request.extendedQuantity) : request.requestedQuantity;
}

/** The days a person gets back when this leave is given back, from whichever balances held them. */
export function daysHeld(request: Parameters<typeof balanceQuantity>[0] & { leaveBalanceId: string | null; linkedLeaveTypeId: string | null; vacationSliceQuantity: Prisma.Decimal | null }): Prisma.Decimal {
  const own = request.leaveBalanceId ? balanceQuantity(request) : new Prisma.Decimal(0);
  if (!request.linkedLeaveTypeId || !request.vacationSliceQuantity) return own;
  // Taken off both leaves at once is still one day each.
  return Prisma.Decimal.min(own.plus(request.vacationSliceQuantity), request.requestedQuantity);
}
