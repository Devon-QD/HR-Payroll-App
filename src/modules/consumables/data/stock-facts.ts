import "server-only";

import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { stockKey } from "@/src/modules/consumables/lib/stock-keys";
import {
  averageCost,
  daysOfCover,
  fitMatches,
  needsReorder,
  stockStatus,
  suggestedOrderQty,
  type FitRule,
  type StockLevels,
  type StockStatus,
} from "@/src/modules/consumables/lib/consumable-rules";

/**
 * The one place stock is worked out from the ledger. Every page, report and
 * alert reads these facts, so they can never disagree.
 */

export const USAGE_WINDOW_DAYS = 90;
const OPEN_ORDER_STATUSES = ["SUBMITTED", "APPROVED", "ORDERED"];

export { stockKey };

export type StoreRow = { locationId: string; name: string; isDefault: boolean };

export async function listStores(organizationId: string): Promise<StoreRow[]> {
  const stores = await prisma.consumableStore.findMany({
    where: { organizationId },
    select: { locationId: true, isDefault: true, location: { select: { name: true } } },
  });
  return stores
    .map((s) => ({ locationId: s.locationId, name: s.location.name, isDefault: s.isDefault }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

/** On hand per item and store: the sum of the ledger. */
export async function loadOnHand(
  organizationId: string,
  filter: { itemIds?: string[]; locationId?: string } = {},
): Promise<Map<string, number>> {
  const rows = await prisma.consumableMovement.groupBy({
    by: ["itemId", "locationId"],
    where: {
      organizationId,
      ...(filter.itemIds ? { itemId: { in: filter.itemIds } } : {}),
      ...(filter.locationId ? { locationId: filter.locationId } : {}),
    },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [stockKey(r.itemId, r.locationId), r._sum.quantity ?? 0]));
}

/** Still to arrive per item and store: open order lines less what has been received against them. */
export async function loadOnOrder(organizationId: string, itemIds?: string[]): Promise<Map<string, number>> {
  const lines = await prisma.consumableOrderLine.findMany({
    where: {
      order: { organizationId, status: { in: OPEN_ORDER_STATUSES } },
      ...(itemIds ? { itemId: { in: itemIds } } : {}),
    },
    select: { id: true, itemId: true, quantity: true, order: { select: { locationId: true } } },
  });
  if (lines.length === 0) return new Map();
  const received = await prisma.consumableMovement.groupBy({
    by: ["orderLineId"],
    where: { organizationId, orderLineId: { in: lines.map((l) => l.id) }, kind: "RECEIVE" },
    _sum: { quantity: true },
  });
  const got = new Map(received.map((r) => [r.orderLineId, r._sum.quantity ?? 0]));
  const out = new Map<string, number>();
  for (const line of lines) {
    const left = Math.max(0, line.quantity - (got.get(line.id) ?? 0));
    if (left === 0) continue;
    const key = stockKey(line.itemId, line.order.locationId);
    out.set(key, (out.get(key) ?? 0) + left);
  }
  return out;
}

/** Units used per item since a date (issues less returns). */
export async function loadUsage(organizationId: string, since: Date, itemIds?: string[]): Promise<Map<string, number>> {
  const rows = await prisma.consumableMovement.groupBy({
    by: ["itemId"],
    where: {
      organizationId,
      kind: { in: ["ISSUE", "RETURN"] },
      occurredAt: { gte: since },
      ...(itemIds ? { itemId: { in: itemIds } } : {}),
    },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.itemId, -(r._sum.quantity ?? 0)]));
}

/** Average cost per item from priced receipts, else the item's standard cost. */
export async function loadUnitCosts(
  organizationId: string,
  items: { id: string; standardCost: unknown }[],
): Promise<Map<string, number | null>> {
  const receipts = await prisma.consumableMovement.findMany({
    where: { organizationId, kind: "RECEIVE", unitCost: { not: null }, itemId: { in: items.map((i) => i.id) } },
    select: { itemId: true, quantity: true, unitCost: true },
  });
  const byItem = new Map<string, { quantity: number; unitCost: number | null }[]>();
  for (const r of receipts) {
    const list = byItem.get(r.itemId) ?? [];
    list.push({ quantity: r.quantity, unitCost: r.unitCost === null ? null : Number(r.unitCost) });
    byItem.set(r.itemId, list);
  }
  return new Map(
    items.map((item) => [
      item.id,
      averageCost(byItem.get(item.id) ?? []) ?? (item.standardCost == null ? null : Number(item.standardCost)),
    ]),
  );
}

export type MachineRow = {
  id: string;
  assetNumber: string;
  label: string;
  product: string;
  manufacturer: string | null;
  modelName: string | null;
  locationName: string | null;
  holderName: string | null;
  departmentId: string | null;
  holderDepartmentId: string | null;
};

/**
 * Machines the viewer may see that any of these fits cover. Reads the asset
 * register with the viewer's asset scope.
 */
export async function loadMachinesForFits(organizationId: string, fits: FitRule[]): Promise<MachineRow[]> {
  if (fits.length === 0) return [];
  const assetIds = [...new Set(fits.flatMap((f) => (f.assetId ? [f.assetId] : [])))];
  const hasModelFits = fits.some((f) => !f.assetId && f.modelName);
  const assets = await prisma.asset.findMany({
    where: {
      AND: [
        await assetWhereFor("view"),
        {
          organizationId,
          archivedAt: null,
          status: { notIn: ["RETIRED", "LOST", "STOLEN"] },
          OR: [
            ...(assetIds.length ? [{ id: { in: assetIds } }] : []),
            ...(hasModelFits ? [{ modelName: { not: null } }] : []),
          ],
        },
      ],
    },
    select: {
      id: true,
      assetNumber: true,
      manufacturer: true,
      modelName: true,
      computerName: true,
      description: true,
      responsibleDepartmentId: true,
      location: { select: { name: true } },
      assignedEmployee: { select: { firstName: true, lastName: true, departmentId: true } },
    },
    orderBy: { assetNumber: "asc" },
  });
  return assets
    .filter((asset) => fits.some((fit) => fitMatches(fit, asset)))
    .map(toMachineRow);
}

export function toMachineRow(asset: {
  id: string;
  assetNumber: string;
  manufacturer: string | null;
  modelName: string | null;
  computerName: string | null;
  description: string | null;
  responsibleDepartmentId: string | null;
  location: { name: string } | null;
  assignedEmployee: { firstName: string; lastName: string; departmentId: string | null } | null;
}): MachineRow {
  const product = assetDisplayName(asset);
  return {
    id: asset.id,
    assetNumber: asset.assetNumber,
    label: asset.computerName?.trim() || asset.description?.trim() || product,
    product,
    manufacturer: asset.manufacturer,
    modelName: asset.modelName,
    locationName: asset.location?.name ?? null,
    holderName: asset.assignedEmployee ? `${asset.assignedEmployee.firstName} ${asset.assignedEmployee.lastName}` : null,
    departmentId: asset.responsibleDepartmentId,
    holderDepartmentId: asset.assignedEmployee?.departmentId ?? null,
  };
}

export type ItemStoreFacts = {
  locationId: string;
  storeName: string;
  onHand: number;
  onOrder: number;
  levels: StockLevels | null;
  shelf: string | null;
  status: StockStatus;
  reorder: boolean;
  suggestedQty: number;
};

export type ItemFacts = {
  id: string;
  name: string;
  partNumber: string | null;
  barcode: string | null;
  unit: string;
  purchaseUnit: string | null;
  unitsPerPurchase: number;
  colour: string | null;
  ratedYield: number | null;
  tracksExpiry: boolean;
  vendorSupplied: boolean;
  isActive: boolean;
  categoryId: string;
  categoryName: string;
  preferredSupplierId: string | null;
  preferredSupplierName: string | null;
  preferredPrice: number | null;
  unitCost: number | null;
  onHand: number;
  onOrder: number;
  used90: number;
  coverDays: number | null;
  /** Worst status over the stores that stock it. */
  status: StockStatus;
  stores: ItemStoreFacts[];
  fits: FitRule[];
  machineCount: number;
};

const STATUS_RANK: Record<StockStatus, number> = { out: 0, low: 1, reorder: 2, over: 3, ok: 4, untracked: 5 };

/**
 * Every item with its stock in each store, worked out from the ledger, levels
 * and open orders. `machines` is filled when asked (it reads the register).
 */
export async function loadItemFacts(
  organizationId: string,
  options: { itemIds?: string[]; includeInactive?: boolean; withMachines?: boolean } = {},
): Promise<{ items: ItemFacts[]; stores: StoreRow[]; machines: MachineRow[] }> {
  const since = new Date(Date.now() - USAGE_WINDOW_DAYS * 86_400_000);
  const [itemRows, stores] = await Promise.all([
    prisma.consumableItem.findMany({
      where: {
        organizationId,
        ...(options.itemIds ? { id: { in: options.itemIds } } : {}),
        ...(options.includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        partNumber: true,
        barcode: true,
        unit: true,
        purchaseUnit: true,
        unitsPerPurchase: true,
        colour: true,
        ratedYield: true,
        tracksExpiry: true,
        vendorSupplied: true,
        isActive: true,
        standardCost: true,
        categoryId: true,
        category: { select: { name: true } },
        levels: true,
        fits: { select: { assetId: true, manufacturer: true, modelName: true } },
        suppliers: {
          orderBy: [{ isPreferred: "desc" }, { createdAt: "asc" }],
          take: 1,
          select: { supplierId: true, price: true, supplier: { select: { name: true } } },
        },
      },
    }),
    listStores(organizationId),
  ]);
  const ids = itemRows.map((i) => i.id);
  const [onHand, onOrder, usage, costs, machines] = await Promise.all([
    loadOnHand(organizationId, { itemIds: ids }),
    loadOnOrder(organizationId, ids),
    loadUsage(organizationId, since, ids),
    loadUnitCosts(organizationId, itemRows),
    options.withMachines ? loadMachinesForFits(organizationId, itemRows.flatMap((i) => i.fits)) : Promise.resolve([]),
  ]);
  const storeName = new Map(stores.map((s) => [s.locationId, s.name]));
  // Stores that hold the item: every store, plus any place with stock or levels for it.
  const items: ItemFacts[] = itemRows.map((item) => {
    const placeIds = new Set<string>(stores.map((s) => s.locationId));
    for (const level of item.levels) placeIds.add(level.locationId);
    for (const key of onHand.keys()) if (key.startsWith(`${item.id}:`)) placeIds.add(key.slice(item.id.length + 1));
    const storeFacts: ItemStoreFacts[] = [...placeIds].map((locationId) => {
      const level = item.levels.find((l) => l.locationId === locationId) ?? null;
      const hand = onHand.get(stockKey(item.id, locationId)) ?? 0;
      const coming = onOrder.get(stockKey(item.id, locationId)) ?? 0;
      const levels: StockLevels | null = level
        ? {
            lowLevel: level.lowLevel,
            reorderPoint: level.reorderPoint,
            maxLevel: level.maxLevel,
            reorderMode: level.reorderMode,
            reorderQty: level.reorderQty,
            alertsOn: level.alertsOn,
          }
        : null;
      const reorder = !item.vendorSupplied && level !== null && needsReorder(hand, coming, levels);
      return {
        locationId,
        storeName: storeName.get(locationId) ?? "Other place",
        onHand: hand,
        onOrder: coming,
        levels,
        shelf: level?.shelf ?? null,
        status: stockStatus(hand, levels),
        reorder,
        suggestedQty: reorder ? suggestedOrderQty(hand, coming, levels, item.unitsPerPurchase) : 0,
      };
    });
    // A store with no levels and nothing in it says nothing about this item.
    const relevant = storeFacts.filter((s) => s.levels || s.onHand !== 0 || s.onOrder > 0);
    const total = relevant.reduce((sum, s) => sum + s.onHand, 0);
    const used90 = usage.get(item.id) ?? 0;
    const status = relevant.length
      ? relevant.reduce<StockStatus>((worst, s) => (STATUS_RANK[s.status] < STATUS_RANK[worst] ? s.status : worst), "untracked")
      : "out";
    const preferred = item.suppliers[0] ?? null;
    return {
      id: item.id,
      name: item.name,
      partNumber: item.partNumber,
      barcode: item.barcode,
      unit: item.unit,
      purchaseUnit: item.purchaseUnit,
      unitsPerPurchase: item.unitsPerPurchase,
      colour: item.colour,
      ratedYield: item.ratedYield,
      tracksExpiry: item.tracksExpiry,
      vendorSupplied: item.vendorSupplied,
      isActive: item.isActive,
      categoryId: item.categoryId,
      categoryName: item.category.name,
      preferredSupplierId: preferred?.supplierId ?? null,
      preferredSupplierName: preferred?.supplier.name ?? null,
      preferredPrice: preferred?.price == null ? null : Number(preferred.price),
      unitCost: costs.get(item.id) ?? null,
      onHand: total,
      onOrder: relevant.reduce((sum, s) => sum + s.onOrder, 0),
      used90,
      coverDays: daysOfCover(total, used90, USAGE_WINDOW_DAYS),
      status,
      stores: relevant.sort((a, b) => a.storeName.localeCompare(b.storeName)),
      fits: item.fits,
      machineCount: options.withMachines ? machines.filter((m) => item.fits.some((f) => fitMatches(f, m))).length : 0,
    };
  });
  return { items, stores, machines };
}

/** Low or out (alerts on), store by store: what Home, the bell and the nav count show. */
export function lowStockLines(items: ItemFacts[]) {
  return items.flatMap((item) =>
    item.vendorSupplied
      ? []
      : item.stores
          .filter((s) => s.levels?.alertsOn && (s.status === "low" || s.status === "out"))
          .map((s) => ({ item, store: s })),
  );
}

/** Store lines at or below their low level (alerts on), split into low and out. Cheap: levels + one sum. */
export async function lowStockCounts(organizationId: string): Promise<{ low: number; out: number }> {
  const levels = await prisma.consumableStockLevel.findMany({
    where: { organizationId, alertsOn: true, item: { isActive: true, vendorSupplied: false } },
    select: { itemId: true, locationId: true, lowLevel: true },
  });
  if (levels.length === 0) return { low: 0, out: 0 };
  const onHand = await loadOnHand(organizationId, { itemIds: [...new Set(levels.map((l) => l.itemId))] });
  let low = 0;
  let out = 0;
  for (const l of levels) {
    const hand = onHand.get(stockKey(l.itemId, l.locationId)) ?? 0;
    if (hand <= 0) out += 1;
    else if (l.lowLevel > 0 && hand <= l.lowLevel) low += 1;
  }
  return { low, out };
}

/** Cheap count for the sidebar badge: store lines low or out. */
export async function countLowStock(organizationId: string): Promise<number> {
  const { low, out } = await lowStockCounts(organizationId);
  return low + out;
}
