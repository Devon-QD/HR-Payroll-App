import { remainingByReceipt, type Receipt } from "@/src/modules/consumables/lib/consumable-rules";

/**
 * Received batches probably still on the shelf (see remainingByReceipt) that
 * expire on or before today + warning days, expired ones included. Pure.
 */
export function expiringBatches<R extends Receipt>(onHand: number, receipts: R[], today: string, warningDays: number): (R & { left: number })[] {
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + warningDays);
  const cutoff = limit.toISOString().slice(0, 10);
  return (remainingByReceipt(receipts, onHand) as (R & { left: number })[]).filter((b) => b.expiresOn !== null && b.expiresOn <= cutoff);
}
