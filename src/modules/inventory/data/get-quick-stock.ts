import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getStarterKits, type StarterKit } from "@/src/modules/inventory/data/get-starter-kits";
import type { Within } from "@/src/modules/inventory/lib/stock-registers";
import { getMovementOptions, type MovementOptions } from "@/src/modules/inventory/data/get-movements";
import { listSuppliers } from "@/src/modules/inventory/data/get-inventory";
import { selfServeCategoryIds } from "@/src/modules/inventory/lib/issue-style";
import type { CounterAsset, UsualUse } from "@/src/modules/inventory/lib/quick-stock";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { APP_TIME_ZONE } from "@/src/lib/today";

export type QuickStockOptions = MovementOptions & {
  /** What went out most in the last 30 days (base units), for one-tap adding. */
  popular: { itemId: string; quantity: number }[];
  /** Per item, the supplier last bought from and the price (base unit), for Receive. */
  lastBought: Record<string, { supplierId: string; price: number | null }>;
  /** Equipment this person may give out or take back. */
  equipment: CounterAsset[];
  /** Every place equipment can be put, not only the rooms that hold stock. */
  places: { id: string; name: string }[];
  /** Items given to the same machine or person three times or more, for "Why so soon?". */
  usual: UsualUse[];
  /** Approved staff requests with something still to give out. */
  waiting: WaitingRequest[];
  /** What a new person usually gets, to put on the ticket in one tap. */
  kits: StarterKit[];
};

export type WaitingRequest = { id: string; number: string; employeeId: string; employee: string; lines: { name: string; quantity: number; unit: { name: string; plural: string | null } }[] };

const DAY = 24 * 60 * 60 * 1000;

/**
 * Everything the quick Issue / Receive screen searches: the Issue stock
 * choices (items, machines and what fits them, people, departments), the
 * suppliers, and the most-issued items of the last 30 days.
 */
export async function getQuickStockOptions(
  organizationId: string,
  now = new Date(),
  limit: { within: Within; visibleAssets: Prisma.AssetWhereInput; assignable?: Prisma.AssetWhereInput | null; requests?: boolean } = { within: null, visibleAssets: {} },
): Promise<QuickStockOptions> {
  const inScope = limit.within ? { categoryId: { in: [...limit.within] } } : {};
  const [options, suppliers, popular, bought, equipment, places, usual, waiting, kits] = await Promise.all([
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
    limit.assignable ? loadEquipment(organizationId, limit.assignable) : Promise.resolve([]),
    limit.assignable ? getAssetLocations() : Promise.resolve([]),
    loadUsual(organizationId, now),
    limit.requests ? loadWaiting(organizationId) : Promise.resolve([]),
    getStarterKits(organizationId),
  ]);
  const shown = new Set(options.items.map((item) => item.id));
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
    equipment,
    places: places.map(({ id, name }) => ({ id, name })),
    usual: usual.filter((row) => shown.has(row.itemId)),
    waiting,
    kits,
  };
}

const personName = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();

/** On the shelf, or with a person. What is paired moves with its main asset, so it is not listed on its own. */
async function loadEquipment(organizationId: string, assignable: Prisma.AssetWhereInput): Promise<CounterAsset[]> {
  const person = { select: { id: true, firstName: true, lastName: true, preferredName: true } } as const;
  const rows = await prisma.asset.findMany({
    where: { AND: [{ organizationId, archivedAt: null, parentAssetId: null, OR: [{ status: "AVAILABLE" }, { status: "ASSIGNED", assignedEmployeeId: { not: null } }] }, assignable] },
    orderBy: { assetNumber: "asc" },
    take: 5000,
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      serialNumber: true,
      manufacturer: true,
      modelName: true,
      description: true,
      status: true,
      categoryDefinitionId: true,
      categoryDefinition: { select: { name: true } },
      location: { select: { name: true } },
      assignedEmployee: person,
      setAsideFor: person,
    },
  });
  return rows.map((a) => ({
    id: a.id,
    assetNumber: a.assetNumber,
    tag: a.assetTag,
    serial: a.serialNumber,
    label: [a.manufacturer, a.modelName].filter(Boolean).join(" ") || a.description || a.assetNumber,
    categoryId: a.categoryDefinitionId,
    categoryName: a.categoryDefinition?.name ?? null,
    place: a.location?.name ?? null,
    holderId: a.status === "ASSIGNED" ? (a.assignedEmployee?.id ?? null) : null,
    holder: a.status === "ASSIGNED" && a.assignedEmployee ? personName(a.assignedEmployee) : null,
    keptForId: a.setAsideFor?.id ?? null,
    keptFor: a.setAsideFor ? personName(a.setAsideFor) : null,
  }));
}

/** Pens and paper that staff just take are left out: nobody is asked about those. */
async function loadUsual(organizationId: string, now: Date): Promise<UsualUse[]> {
  const categories = await prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true, issueStyle: true } });
  const free = selfServeCategoryIds(categories);
  const since = new Date(now.getTime() - 730 * DAY);
  return prisma.$queryRaw<UsualUse[]>`
    SELECT l."itemId", COALESCE(t."recipientAssetId", t."recipientEmployeeId") AS "targetId",
           COUNT(DISTINCT t."id")::int AS "times",
           to_char(MIN(t."occurredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${APP_TIME_ZONE}), 'YYYY-MM-DD') AS "first",
           to_char(MAX(t."occurredAt" AT TIME ZONE 'UTC' AT TIME ZONE ${APP_TIME_ZONE}), 'YYYY-MM-DD') AS "last"
    FROM "inventory"."transaction_lines" l
    JOIN "inventory"."transactions" t ON t."id" = l."transactionId"
    JOIN "inventory"."items" i ON i."id" = l."itemId"
    WHERE t."organizationId" = ${organizationId} AND t."type" = 'ISSUE' AND t."status" = 'POSTED' AND t."reversesId" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "inventory"."transactions" r WHERE r."reversesId" = t."id")
      AND t."occurredAt" >= ${since}
      AND COALESCE(t."recipientAssetId", t."recipientEmployeeId") IS NOT NULL
      AND NOT (i."categoryId" = ANY(${free}))
    GROUP BY 1, 2
    HAVING COUNT(DISTINCT t."id") >= 3`;
}

async function loadWaiting(organizationId: string): Promise<WaitingRequest[]> {
  const rows = await prisma.inventoryRequest.findMany({
    where: { organizationId, status: "APPROVED" },
    orderBy: { createdAt: "asc" },
    take: 20,
    select: {
      id: true,
      number: true,
      employeeId: true,
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { quantity: true, issued: true, item: { select: { name: true, baseUnit: { select: { name: true, plural: true } } } } } },
    },
  });
  return rows
    .map((r) => ({
      id: r.id,
      number: r.number,
      employeeId: r.employeeId,
      employee: personName(r.employee),
      lines: r.lines.map((l) => ({ name: l.item.name, quantity: Number(l.quantity) - Number(l.issued), unit: l.item.baseUnit })).filter((l) => l.quantity > 0),
    }))
    .filter((r) => r.lines.length > 0);
}
