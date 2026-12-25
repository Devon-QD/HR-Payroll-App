import "server-only";

import { prisma } from "@/lib/prisma";
import { categoryChain, listCategories, listPolicies } from "@/src/modules/inventory/data/get-inventory";
import { quantityLabel, resolveLevels } from "@/src/modules/inventory/lib/levels";
import { requestLineStock, type RequestLineStock } from "@/src/modules/inventory/lib/request-stock";
import { toMilli } from "@/src/modules/inventory/lib/quantity";

/**
 * For requests to decide or give out: each line against what is free now and
 * the item's reorder point. The caller passes only requests its viewer may
 * see; their own page shows the same stock.
 */
export async function getRequestStock(organizationId: string, requestIds: string[]): Promise<Map<string, RequestLineStock[]>> {
  if (requestIds.length === 0) return new Map();
  const lines = await prisma.inventoryRequestLine.findMany({
    where: { requestId: { in: requestIds }, request: { organizationId } },
    orderBy: { lineNo: "asc" },
    select: {
      requestId: true,
      quantity: true,
      issued: true,
      item: { select: { id: true, name: true, categoryId: true, baseUnit: { select: { name: true, plural: true } } } },
      reservations: { select: { quantity: true } },
    },
  });
  const itemIds = [...new Set(lines.map((line) => line.item.id))];
  const [balances, policies, categories] = await Promise.all([
    prisma.inventoryBalance.groupBy({ by: ["itemId"], where: { organizationId, itemId: { in: itemIds } }, _sum: { onHand: true, reserved: true } }),
    listPolicies(organizationId),
    listCategories(organizationId),
  ]);
  const free = new Map(balances.map((b) => [b.itemId, Math.max(0, (toMilli(b._sum.onHand) ?? 0) - (toMilli(b._sum.reserved) ?? 0)) / 1000]));
  const out = new Map<string, RequestLineStock[]>();
  for (const line of lines) {
    const { levels } = resolveLevels(policies, { id: line.item.id, categoryChain: categoryChain(line.item.categoryId, categories) });
    const held = line.reservations.reduce((sum, r) => sum + (toMilli(r.quantity) ?? 0), 0) / 1000;
    const unit = line.item.baseUnit;
    const row = requestLineStock({
      name: line.item.name,
      wanted: ((toMilli(line.quantity) ?? 0) - (toMilli(line.issued) ?? 0)) / 1000,
      held,
      free: free.get(line.item.id) ?? 0,
      reorderAt: levels?.reorderAt ?? null,
      label: (quantity) => quantityLabel(quantity, unit),
    });
    out.set(line.requestId, [...(out.get(line.requestId) ?? []), row]);
  }
  return out;
}
