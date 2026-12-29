import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { APP_TIME_ZONE, isoDateInTimeZone } from "@/src/lib/today";
import { issueStyleOf } from "@/src/modules/inventory/lib/issue-style";
import type { UseFacts } from "@/src/modules/inventory/lib/order-suggestion";

/** What each item's order amount is worked out from. `itemId` for one item, else every item. */
export async function loadUseFacts(organizationId: string, itemId: string | null = null, now = new Date()): Promise<Map<string, UseFacts>> {
  const since = new Date(now.getTime() - 365 * 86_400_000);
  const one = itemId ? Prisma.sql`AND l."itemId" = ${itemId}` : Prisma.empty;
  const [use, first, counted, items, categories] = await Promise.all([
    // The same issues the stock use report counts: posted and not reversed.
    prisma.$queryRaw<{ itemId: string; month: string; quantity: number; issues: number }[]>`
      SELECT l."itemId", to_char(t."occurredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${APP_TIME_ZONE}, 'YYYY-MM') AS "month", sum(l."quantity")::float8 AS "quantity", count(DISTINCT t."id")::int AS "issues"
      FROM "inventory"."transaction_lines" l JOIN "inventory"."transactions" t ON t."id" = l."transactionId"
      WHERE t."organizationId" = ${organizationId} AND t."type" = 'ISSUE' AND t."status" = 'POSTED' AND t."reversesId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "inventory"."transactions" r WHERE r."reversesId" = t."id")
        AND t."occurredAt" >= ${since} ${one}
      GROUP BY 1, 2`,
    prisma.$queryRaw<{ itemId: string; at: Date }[]>`
      SELECT l."itemId", min(t."occurredAt") AS "at"
      FROM "inventory"."transaction_lines" l JOIN "inventory"."transactions" t ON t."id" = l."transactionId"
      WHERE t."organizationId" = ${organizationId} AND t."status" IN ('POSTED', 'REVERSED') ${one}
      GROUP BY 1`,
    prisma.$queryRaw<{ itemId: string; at: Date }[]>`
      SELECT l."itemId", max(s."decidedAt") AS "at"
      FROM "inventory"."stocktake_lines" l JOIN "inventory"."stocktakes" s ON s."id" = l."stocktakeId"
      WHERE s."organizationId" = ${organizationId} AND s."status" = 'APPROVED' AND l."counted" IS NOT NULL ${one}
      GROUP BY 1`,
    prisma.inventoryItem.findMany({
      where: { organizationId, status: "ACTIVE", ...(itemId ? { id: itemId } : {}) },
      select: { id: true, categoryId: true, suppliers: { where: { supplier: { isActive: true } }, orderBy: { isPreferred: "desc" }, select: { isPreferred: true, leadTimeDays: true, supplier: { select: { leadTimeDays: true } } } } },
    }),
    prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true, issueStyle: true } }),
  ]);
  const firstAt = new Map(first.map((r) => [r.itemId, r.at]));
  const countedAt = new Map(counted.map((r) => [r.itemId, r.at]));
  const months = new Map<string, { month: string; quantity: number; issues: number }[]>();
  for (const { itemId: id, ...row } of use) months.set(id, [...(months.get(id) ?? []), row]);
  return new Map(
    items.map((item) => {
      const rows = months.get(item.id) ?? [];
      const day = (d: Date | null | undefined) => (d ? isoDateInTimeZone(d) : null);
      // The item's own delivery time from its preferred supplier, else that supplier's usual one.
      const lead = item.suppliers.map((s) => s.leadTimeDays ?? s.supplier.leadTimeDays).find((d) => d !== null) ?? null;
      return [
        item.id,
        {
          months: rows.map(({ month, quantity }) => ({ month, quantity })),
          issues: rows.reduce((sum, r) => sum + r.issues, 0),
          since: day(firstAt.get(item.id)),
          leadTimeDays: lead,
          selfServe: issueStyleOf(item.categoryId, categories) === "SELF_SERVE",
          lastCounted: day(countedAt.get(item.id)),
        },
      ];
    }),
  );
}
