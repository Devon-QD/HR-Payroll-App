import { Prisma } from "@/generated/prisma/client";

/**
 * What a leave request holds or takes on its balance: all its days, except
 * sick days past the balance under a sick leave policy (extendedQuantity,
 * step 3), which take nothing. Every balance movement uses this.
 */
export function balanceQuantity(request: { requestedQuantity: Prisma.Decimal; extendedQuantity: Prisma.Decimal | null }): Prisma.Decimal {
  return request.extendedQuantity ? request.requestedQuantity.minus(request.extendedQuantity) : request.requestedQuantity;
}
