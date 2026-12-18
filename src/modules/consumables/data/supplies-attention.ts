import { prisma } from "@/lib/prisma";
import { lowStockCounts } from "@/src/modules/consumables/data/stock-facts";

export type SuppliesAttention = {
  /** Store lines at or below their low level. */
  low: number;
  /** Store lines with none left. */
  out: number;
  /** Orders someone else asked for, waiting for this viewer's approval. */
  ordersToApprove: number;
  /** Orders placed with the supplier and due today or earlier. */
  deliveriesDue: number;
};

export const NO_SUPPLIES_ATTENTION: SuppliesAttention = { low: 0, out: 0, ordersToApprove: 0, deliveriesDue: 0 };

/** What Home's Needs you shows to people who manage supplies. */
export async function getSuppliesAttention(organizationId: string, userId: string): Promise<SuppliesAttention> {
  const endOfToday = new Date();
  endOfToday.setUTCHours(23, 59, 59, 999);
  const [{ low, out }, ordersToApprove, deliveriesDue] = await Promise.all([
    lowStockCounts(organizationId),
    prisma.consumableOrder.count({ where: { organizationId, status: "SUBMITTED", requestedByUserId: { not: userId } } }),
    prisma.consumableOrder.count({ where: { organizationId, status: "ORDERED", expectedOn: { lte: endOfToday } } }),
  ]);
  return { low, out, ordersToApprove, deliveriesDue };
}
