import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { RESERVATION_TYPES } from "@/src/modules/inventory/lib/ledger-rules";
import { lineSign, weightedAverageCost, type CostLine } from "@/src/modules/inventory/lib/movements";

/**
 * Weighted average cost of one base unit for each item, from its posted
 * lines (oldest first). Items with no recorded cost are left out.
 */
export async function averageCosts(
  organizationId: string,
  itemIds: string[],
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (itemIds.length === 0) return out;
  const lines = await db.inventoryTransactionLine.findMany({
    where: {
      itemId: { in: [...new Set(itemIds)] },
      transaction: { organizationId, status: { in: ["POSTED", "REVERSED"] }, type: { notIn: [...RESERVATION_TYPES] } },
    },
    orderBy: [{ transaction: { postedAt: "asc" } }, { lineNo: "asc" }],
    select: { itemId: true, quantity: true, unitCost: true, fromLocationId: true, toLocationId: true },
  });
  const byItem = new Map<string, CostLine[]>();
  for (const l of lines) {
    const sign = lineSign(l.fromLocationId, l.toLocationId);
    if (sign === 0) continue;
    const list = byItem.get(l.itemId) ?? [];
    list.push({ sign, quantity: Number(l.quantity), unitCost: l.unitCost === null ? null : Number(l.unitCost) });
    byItem.set(l.itemId, list);
  }
  for (const [itemId, list] of byItem) {
    const cost = weightedAverageCost(list);
    if (cost !== null) out.set(itemId, cost);
  }
  return out;
}
