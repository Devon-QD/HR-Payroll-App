import "server-only";

import { prisma } from "@/lib/prisma";
import { locationPathLabel } from "@/src/modules/assets/lib/location-tree";
import { listLocationTree } from "@/src/modules/inventory/data/get-inventory";
import { selfServeCategoryIds } from "@/src/modules/inventory/lib/issue-style";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { unionWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { toMilli } from "@/src/modules/inventory/lib/quantity";
import { staleLines, summarize, type CountLine, type StocktakeStatus } from "@/src/modules/inventory/lib/stocktakes";

async function names(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!unique.length) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
}

export type StocktakeListRow = {
  id: string;
  number: string;
  title: string;
  status: StocktakeStatus;
  startedAt: Date;
  startedBy: string;
  places: string;
  lines: number;
  counted: number;
  differences: number;
};

/** Counts a person limited to some categories may open: every line is stock they look after. */
export const countWithin = (within: Within) => (within ? { lines: { every: { item: { categoryId: { in: [...within] } } } } } : {});

/** The categories whose counts this person may open, to count or to approve. */
export const countsWithin = (access: InventoryAccess): Within => unionWithin(access.within("inventory.stocktake"), access.within("inventory.stocktake.approve"));

export async function listStocktakes(organizationId: string, within: Within = null): Promise<StocktakeListRow[]> {
  const [rows, tree] = await Promise.all([
    prisma.inventoryStocktake.findMany({
      where: { organizationId, ...countWithin(within) },
      orderBy: [{ startedAt: "desc" }],
      take: 200,
      select: {
        id: true,
        number: true,
        title: true,
        status: true,
        startedAt: true,
        startedByUserId: true,
        locationIds: true,
        lines: { select: { expected: true, counted: true } },
      },
    }),
    listLocationTree(organizationId),
  ]);
  const people = await names(rows.map((r) => r.startedByUserId));
  return rows.map((r) => {
    const counted = r.lines.filter((l) => l.counted !== null);
    return {
      id: r.id,
      number: r.number,
      title: r.title,
      status: r.status as StocktakeStatus,
      startedAt: r.startedAt,
      startedBy: people.get(r.startedByUserId) ?? "",
      places: r.locationIds.length ? r.locationIds.map((id) => locationPathLabel(id, tree)).join(", ") : "Every stock location",
      lines: r.lines.length,
      counted: counted.length,
      differences: counted.filter((l) => Number(l.counted) !== Number(l.expected)).length,
    };
  });
}

export async function getStocktake(organizationId: string, id: string, within: Within = null) {
  const [s, tree, categories] = await Promise.all([
    prisma.inventoryStocktake.findFirst({
      where: { id, organizationId, ...countWithin(within) },
      include: {
        lines: {
          include: {
            item: { select: { id: true, name: true, sku: true, categoryId: true, barcode: true, baseUnit: { select: { name: true, plural: true, allowsFraction: true } }, units: { select: { barcode: true } } } },
            batch: { select: { batchNumber: true, expiresOn: true } },
          },
        },
      },
    }),
    listLocationTree(organizationId),
    prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true, issueStyle: true } }),
  ]);
  if (!s) return null;
  const selfServe = new Set(selfServeCategoryIds(categories));
  // What was used and what was corrected are two movements.
  const movements =
    s.status === "APPROVED"
      ? await prisma.inventoryTransaction.findMany({
          where: { organizationId, idempotencyKey: { in: [`stocktake:${s.id}`, `stocktake-used:${s.id}`] } },
          orderBy: { type: "desc" },
          select: { id: true, number: true },
        })
      : [];
  const people = await names([s.startedByUserId, s.submittedByUserId, s.decidedByUserId, ...s.lines.map((l) => l.countedByUserId)]);
  const lines = s.lines
    .map((l) => ({
      id: l.id,
      itemId: l.itemId,
      locationId: l.locationId,
      batchId: l.batchId,
      expected: toMilli(l.expected) ?? 0,
      counted: l.counted === null ? null : (toMilli(l.counted) ?? 0),
      reason: l.reason,
      note: l.note,
      addedDuringCount: l.addedDuringCount,
      countedBy: l.countedByUserId ? (people.get(l.countedByUserId) ?? null) : null,
      item: {
        id: l.item.id,
        name: l.item.name,
        categoryId: l.item.categoryId,
        sku: l.item.sku,
        barcodes: [l.item.barcode, ...l.item.units.map((u) => u.barcode)].filter((b): b is string => Boolean(b)),
        unit: { name: l.item.baseUnit.name, plural: l.item.baseUnit.plural },
        allowsFraction: l.item.baseUnit.allowsFraction,
        selfServe: selfServe.has(l.item.categoryId),
      },
      place: locationPathLabel(l.locationId, tree),
      batch: l.batch ? { number: l.batch.batchNumber, expiresOn: l.batch.expiresOn ? l.batch.expiresOn.toISOString().slice(0, 10) : null } : null,
    }))
    .sort((a, b) => a.place.localeCompare(b.place) || a.item.name.localeCompare(b.item.name) || (a.batch?.number ?? "").localeCompare(b.batch?.number ?? ""));

  let stale = 0;
  if (s.status === "COUNTING" || s.status === "SUBMITTED") {
    const balances = lines.length
      ? await prisma.inventoryBalance.findMany({
          where: { organizationId, itemId: { in: [...new Set(lines.map((l) => l.itemId))] }, locationId: { in: [...new Set(lines.map((l) => l.locationId))] } },
          select: { itemId: true, locationId: true, batchId: true, onHand: true },
        })
      : [];
    const current = new Map(balances.map((b) => [`${b.itemId}|${b.locationId}|${b.batchId ?? ""}`, toMilli(b.onHand) ?? 0]));
    stale = staleLines(lines as CountLine[], current, (l) => `${l.itemId}|${l.locationId}|${l.batchId ?? ""}`).length;
  }

  return {
    id: s.id,
    number: s.number,
    title: s.title,
    status: s.status as StocktakeStatus,
    blind: s.blind,
    notes: s.notes,
    places: s.locationIds.length ? s.locationIds.map((lid) => locationPathLabel(lid, tree)) : null,
    locationIds: s.locationIds,
    categoryIds: s.categoryIds,
    startedAt: s.startedAt,
    startedBy: people.get(s.startedByUserId) ?? null,
    startedByUserId: s.startedByUserId,
    submittedAt: s.submittedAt,
    submittedBy: s.submittedByUserId ? (people.get(s.submittedByUserId) ?? null) : null,
    submittedByUserId: s.submittedByUserId,
    /** Everyone who sent it or counted part of it. */
    countedByUserIds: [...new Set([s.submittedByUserId, ...s.lines.map((l) => l.countedByUserId)].filter((x): x is string => Boolean(x)))],
    decidedAt: s.decidedAt,
    decidedBy: s.decidedByUserId ? (people.get(s.decidedByUserId) ?? null) : null,
    decisionNote: s.decisionNote,
    movements,
    lines,
    summary: summarize(lines as CountLine[]),
    stale,
  };
}

export type StocktakeDetail = NonNullable<Awaited<ReturnType<typeof getStocktake>>>;

/** Items and batches for "add an item found here". */
export async function listCountableItems(organizationId: string, within: Within = null) {
  const items = await prisma.inventoryItem.findMany({
    where: { organizationId, status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, sku: true, tracksBatches: true, batches: { orderBy: { batchNumber: "asc" }, select: { id: true, batchNumber: true } } },
  });
  return items.map((i) => ({ id: i.id, label: `${i.name} (${i.sku})`, tracksBatches: i.tracksBatches, batches: i.batches.map((b) => ({ id: b.id, label: b.batchNumber })) }));
}
