import "server-only";

import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone } from "@/src/lib/today";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { selfServeCategoryIds } from "@/src/modules/inventory/lib/issue-style";
import { usesByItem, type ItemUse } from "@/src/modules/inventory/lib/uses";

export type Uses = { rows: ItemUse[]; /** The same year in the consumption report, for those who may open it. */ reportHref: string | null };

/**
 * The supplies given to a person, or for a machine, in the last twelve months
 * (issues that stand). Only stock the viewer looks after; null when they see none.
 */
export async function getUses(target: { employeeId: string } | { assetId: string }, now = new Date()): Promise<Uses | null> {
  const access = await getStockAccess();
  if (!access) return null;
  const within = access.within("inventory.view");
  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - 1);
  const [lines, categories] = await Promise.all([
    prisma.inventoryTransactionLine.findMany({
      where: {
        ...(within ? { item: { categoryId: { in: [...within] } } } : {}),
        transaction: {
          organizationId: access.organizationId,
          type: "ISSUE",
          status: "POSTED",
          reversesId: null,
          reversedBy: { is: null },
          occurredAt: { gte: since },
          ...("employeeId" in target ? { recipientEmployeeId: target.employeeId } : { recipientAssetId: target.assetId }),
        },
      },
      select: { quantity: true, transactionId: true, item: { select: { id: true, name: true, categoryId: true, baseUnit: { select: { name: true, plural: true } } } }, transaction: { select: { occurredAt: true } } },
    }),
    prisma.inventoryCategory.findMany({ where: { organizationId: access.organizationId }, select: { id: true, parentId: true, issueStyle: true } }),
  ]);
  const free = new Set(selfServeCategoryIds(categories));
  const only = "employeeId" in target ? `recipient:e:${target.employeeId}` : `asset:${target.assetId}`;
  return {
    rows: usesByItem(
      lines.filter((l) => !free.has(l.item.categoryId)).map((l) => ({ itemId: l.item.id, name: l.item.name, unit: l.item.baseUnit, quantity: Number(l.quantity), ticket: l.transactionId, on: isoDateInTimeZone(l.transaction.occurredAt) })),
    ),
    reportHref: access.capabilities.can("inventory.view") ? `/reports/assets/consumption?${new URLSearchParams({ period: "12-months", by: "item", only }).toString()}` : null,
  };
}
