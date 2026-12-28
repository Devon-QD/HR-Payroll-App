import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { Within } from "@/src/modules/inventory/lib/stock-registers";
import { getMovementOptions, type MovementOptions } from "@/src/modules/inventory/data/get-movements";
import { listSuppliers } from "@/src/modules/inventory/data/get-inventory";

export type QuickStockOptions = MovementOptions & {
  /** What went out most in the last 30 days (base units), for one-tap adding. */
  popular: { itemId: string; quantity: number }[];
  /** Per item, the supplier last bought from and the price (base unit), for Receive. */
  lastBought: Record<string, { supplierId: string; price: number | null }>;
};

const DAY = 24 * 60 * 60 * 1000;

/**
 * Everything the quick Issue / Receive screen searches: the Issue stock
 * choices (items, machines and what fits them, people, departments), the
 * suppliers, and the most-issued items of the last 30 days.
 */
export async function getQuickStockOptions(
  organizationId: string,
  now = new Date(),
  limit: { within: Within; visibleAssets: Prisma.AssetWhereInput } = { within: null, visibleAssets: {} },
): Promise<QuickStockOptions> {
  const inScope = limit.within ? { categoryId: { in: [...limit.within] } } : {};
  const [options, suppliers, popular, bought] = await Promise.all([
    getMovementOptions(organizationId, "issue", limit),
    listSuppliers(organizationId),
    prisma.inventoryTransactionLine.groupBy({
      by: ["itemId"],
      where: {
        item: { organizationId, status: "ACTIVE", ...inScope },
        transaction: { organizationId, type: "ISSUE", status: "POSTED", reversesId: null, reversedBy: { is: null }, occurredAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      },
      _sum: { quantity: true },
    }),
    prisma.inventoryItemSupplier.findMany({
      where: { item: { organizationId, status: "ACTIVE", ...inScope }, supplier: { isActive: true } },
      orderBy: [{ lastPurchasedOn: { sort: "desc", nulls: "last" } }],
      select: { itemId: true, supplierId: true, lastPrice: true, isPreferred: true },
    }),
  ]);
  const lastBought: QuickStockOptions["lastBought"] = {};
  for (const b of bought) {
    if (lastBought[b.itemId]) continue;
    lastBought[b.itemId] = { supplierId: b.supplierId, price: b.lastPrice === null ? null : Number(b.lastPrice) };
  }
  return {
    ...options,
    suppliers: suppliers.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name })),
    popular: popular
      .map((p) => ({ itemId: p.itemId, quantity: Math.abs(Number(p._sum.quantity ?? 0)) }))
      .filter((p) => p.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 8),
    lastBought,
  };
}
