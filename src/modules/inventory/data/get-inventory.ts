import "server-only";

import { prisma } from "@/lib/prisma";
import { locationPathLabel, LOCATION_KIND_LABELS, isLocationKind } from "@/src/modules/assets/lib/location-tree";
import {
  resolveLevels,
  stockStatus,
  worstStatus,
  type Levels,
  type LevelSource,
  type PolicyRow,
  type StockStatus,
} from "@/src/modules/inventory/lib/levels";
import { TRANSACTION_LABELS, isTransactionType } from "@/src/modules/inventory/lib/ledger-rules";
import { issueTargetLabel } from "@/src/modules/inventory/lib/issue-chain";
import { isWithin, stockRegisterOf, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { isIssueStyle, issueStyleOf, type IssueStyle } from "@/src/modules/inventory/lib/issue-style";
import { loadOnOrder } from "@/src/modules/inventory/data/get-on-order";
import { loadUseFacts } from "@/src/modules/inventory/data/get-use-facts";
import { comingOf, type OnOrder } from "@/src/modules/inventory/lib/on-order";
import { orderAdvice, statusWithAdvice, type OrderAdvice } from "@/src/modules/inventory/lib/order-suggestion";
import { todayIsoDate } from "@/src/lib/today";

const num = (v: { toString(): string } | null | undefined): number | null => (v === null || v === undefined ? null : Number(v.toString()));
const num0 = (v: { toString(): string } | null | undefined): number => num(v) ?? 0;

// ─── Categories ─────────────────────────────────────────────────────────────

export type CategoryRow = {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  isActive: boolean;
  depth: number;
  /** "Printer supplies › Toner". */
  path: string;
  itemCount: number;
  childCount: number;
  /** The register set on this category itself, and the one that looks after it (its own or a parent's). */
  managementGroupId: string | null;
  lookedAfterBy: { id: string; name: string } | null;
  /** How it is given out: chosen here, and what applies (its own or a parent's). */
  issueStyle: IssueStyle | null;
  givenOut: IssueStyle;
};

export async function listCategories(organizationId: string): Promise<CategoryRow[]> {
  const rows = await prisma.inventoryCategory.findMany({
    where: { organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      parentId: true,
      name: true,
      description: true,
      isActive: true,
      managementGroupId: true,
      issueStyle: true,
      managementGroup: { select: { id: true, name: true } },
      _count: { select: { items: true, children: true } },
    },
  });
  const registers = new Map(rows.flatMap((r) => (r.managementGroup ? [[r.managementGroup.id, r.managementGroup] as const] : [])));
  const byParent = new Map<string | null, typeof rows>();
  for (const r of rows) byParent.set(r.parentId, [...(byParent.get(r.parentId) ?? []), r]);
  const out: CategoryRow[] = [];
  const walk = (parentId: string | null, depth: number, prefix: string) => {
    for (const r of byParent.get(parentId) ?? []) {
      const path = prefix ? `${prefix} › ${r.name}` : r.name;
      out.push({ id: r.id, parentId: r.parentId, name: r.name, description: r.description, isActive: r.isActive, depth, path, itemCount: r._count.items, childCount: r._count.children, managementGroupId: r.managementGroupId, lookedAfterBy: registers.get(stockRegisterOf(r.id, rows) ?? "") ?? null, issueStyle: isIssueStyle(r.issueStyle) ? r.issueStyle : null, givenOut: issueStyleOf(r.id, rows) });
      if (depth < 6) walk(r.id, depth + 1, path);
    }
  };
  walk(null, 0, "");
  return out;
}

/** The category and its parents, nearest first (for levels that fall back). */
export function categoryChain(categoryId: string, categories: { id: string; parentId: string | null }[]): string[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const chain: string[] = [];
  let current = byId.get(categoryId);
  while (current && chain.length < 8 && !chain.includes(current.id)) {
    chain.push(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

// ─── Units, suppliers, fields ───────────────────────────────────────────────

export async function listUnits(organizationId: string) {
  return prisma.inventoryUnit.findMany({
    where: { organizationId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, code: true, name: true, plural: true, allowsFraction: true, isActive: true, _count: { select: { baseFor: true, packs: true } } },
  });
}

export async function listSuppliers(organizationId: string) {
  return prisma.inventorySupplier.findMany({
    where: { organizationId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      contactName: true,
      phone: true,
      email: true,
      website: true,
      address: true,
      leadTimeDays: true,
      notes: true,
      isActive: true,
      _count: { select: { items: true, assets: true } },
    },
  });
}

export async function listFieldDefinitions(organizationId: string) {
  return prisma.inventoryFieldDefinition.findMany({
    where: { organizationId },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { id: true, categoryId: true, key: true, label: true, fieldType: true, required: true, options: true, unit: true, isActive: true },
  });
}

// ─── Stock locations ────────────────────────────────────────────────────────

export type StockLocationRow = { locationId: string; name: string; path: string; kind: string | null; kindLabel: string | null; isDefault: boolean; holdsStock: boolean; hasStock: boolean };

export async function listLocationTree(organizationId: string) {
  return prisma.location.findMany({
    where: { organizationId, status: "ACTIVE" },
    orderBy: { name: "asc" },
    select: { id: true, parentId: true, name: true, kind: true },
  });
}

export async function listStockLocations(organizationId: string, { includeOff = false } = {}): Promise<StockLocationRow[]> {
  const [settings, tree, stocked] = await Promise.all([
    prisma.inventoryLocationSetting.findMany({
      where: { organizationId, ...(includeOff ? {} : { holdsStock: true }) },
      select: { locationId: true, isDefault: true, holdsStock: true },
    }),
    listLocationTree(organizationId),
    prisma.inventoryBalance.groupBy({ by: ["locationId"], where: { organizationId, onHand: { gt: 0 } } }),
  ]);
  const withStock = new Set(stocked.map((s) => s.locationId));
  const names = new Map(tree.map((t) => [t.id, t]));
  return settings
    .filter((s) => names.has(s.locationId))
    .map((s) => {
      const loc = names.get(s.locationId)!;
      return {
        locationId: s.locationId,
        name: loc.name,
        path: locationPathLabel(s.locationId, tree),
        kind: loc.kind,
        kindLabel: loc.kind && isLocationKind(loc.kind) ? LOCATION_KIND_LABELS[loc.kind] : null,
        isDefault: s.isDefault,
        holdsStock: s.holdsStock,
        hasStock: withStock.has(s.locationId),
      };
    })
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.path.localeCompare(b.path));
}

// ─── Levels ─────────────────────────────────────────────────────────────────

export async function listPolicies(organizationId: string, where: { itemId?: string } = {}): Promise<(PolicyRow & { id: string })[]> {
  const rows = await prisma.inventoryReorderPolicy.findMany({
    where: where.itemId
      ? { organizationId, OR: [{ itemId: where.itemId }, { itemId: null }] }
      : { organizationId },
  });
  return rows.map((r) => ({
    id: r.id,
    categoryId: r.categoryId,
    itemId: r.itemId,
    locationId: r.locationId,
    earlyWarnAt: num(r.earlyWarnAt),
    reorderAt: num(r.reorderAt),
    criticalAt: num(r.criticalAt),
    minLevel: num(r.minLevel),
    maxLevel: num(r.maxLevel),
    reorderQuantity: num(r.reorderQuantity),
    alertsOn: r.alertsOn,
  }));
}

// ─── Register ───────────────────────────────────────────────────────────────

export type RegisterRow = {
  id: string;
  sku: string;
  name: string;
  brand: string | null;
  model: string | null;
  barcode: string | null;
  status: string;
  categoryId: string;
  categoryPath: string;
  unit: { name: string; plural: string | null };
  photoFileId: string | null;
  onHand: number;
  reserved: number;
  available: number;
  levels: Levels | null;
  stock: StockStatus;
  suggested: number | null;
  /** How that amount was worked out; null when nothing is due. */
  advice: OrderAdvice | null;
  /** On the list for how fast it is used, not for a level somebody typed. */
  lowByUse: boolean;
  /** Ordered and not here yet. */
  onOrder: OnOrder | null;
  /** Low, but what is ordered is enough. */
  onTheWay: boolean;
  locations: { locationId: string; available: number; onHand: number }[];
  lastMovedAt: Date | null;
};

export type RegisterFilters = { q?: string; category?: string; location?: string; status?: string; archived?: boolean };

export async function getRegister(organizationId: string, filters: RegisterFilters = {}, within: Within = null) {
  const [facts, onOrders, items, categories, policies, locations] = await Promise.all([
    loadUseFacts(organizationId),
    loadOnOrder(organizationId),
    prisma.inventoryItem.findMany({
      where: { organizationId, status: filters.archived ? "ARCHIVED" : "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) },
      orderBy: { name: "asc" },
      select: {
        id: true,
        sku: true,
        name: true,
        brand: true,
        model: true,
        barcode: true,
        status: true,
        categoryId: true,
        photoFileId: true,
        baseUnit: { select: { name: true, plural: true } },
        balances: { select: { locationId: true, onHand: true, reserved: true, updatedAt: true } },
      },
    }),
    listCategories(organizationId),
    listPolicies(organizationId),
    listStockLocations(organizationId),
  ]);
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const today = todayIsoDate();
  const all: RegisterRow[] = items.map((item) => {
    const chain = categoryChain(item.categoryId, categories);
    const onHand = item.balances.reduce((n, b) => n + num0(b.onHand), 0);
    const reserved = item.balances.reduce((n, b) => n + num0(b.reserved), 0);
    const available = onHand - reserved;
    const { levels } = resolveLevels(policies, { id: item.id, categoryChain: chain });
    const byLocation = new Map<string, { onHand: number; reserved: number }>();
    for (const b of item.balances) {
      const cur = byLocation.get(b.locationId) ?? { onHand: 0, reserved: 0 };
      cur.onHand += num0(b.onHand);
      cur.reserved += num0(b.reserved);
      byLocation.set(b.locationId, cur);
    }
    // Overall against the item's own levels, plus any location with levels of its own.
    const statuses: StockStatus[] = [stockStatus(available, levels)];
    for (const [locationId, v] of byLocation) {
      if (policies.some((p) => p.itemId === item.id && p.locationId === locationId)) {
        statuses.push(stockStatus(v.onHand - v.reserved, resolveLevels(policies, { id: item.id, categoryChain: chain }, locationId).levels));
      }
    }
    const lastMovedAt = item.balances.reduce<Date | null>((d, b) => (!d || b.updatedAt > d ? b.updatedAt : d), null);
    const byLevels = worstStatus(statuses);
    // Archived stock is not ordered.
    const use = facts.get(item.id);
    const onOrder = onOrders.get(item.id) ?? null;
    const advice = use ? orderAdvice({ available, coming: comingOf(onOrder), levels, facts: use, unit: item.baseUnit, today }) : null;
    const stock = statusWithAdvice(byLevels, levels, advice);
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      brand: item.brand,
      model: item.model,
      barcode: item.barcode,
      status: item.status,
      categoryId: item.categoryId,
      categoryPath: categoryById.get(item.categoryId)?.path ?? "",
      unit: item.baseUnit,
      photoFileId: item.photoFileId,
      onHand,
      reserved,
      available,
      levels,
      stock,
      lowByUse: stock !== byLevels,
      onOrder,
      onTheWay: advice?.onTheWay ?? false,
      suggested: advice?.amount ?? null,
      advice,
      locations: [...byLocation].map(([locationId, v]) => ({ locationId, onHand: v.onHand, available: v.onHand - v.reserved })).filter((l) => l.onHand !== 0),
      lastMovedAt,
    };
  });

  const q = filters.q?.trim().toLowerCase() ?? "";
  const inCategory = filters.category ? new Set([filters.category, ...categories.filter((c) => categoryChain(c.id, categories).includes(filters.category!)).map((c) => c.id)]) : null;
  const rows = all.filter((r) => {
    if (q && ![r.name, r.sku, r.barcode, r.brand, r.model, r.categoryPath].some((v) => v?.toLowerCase().includes(q))) return false;
    if (inCategory && !inCategory.has(r.categoryId)) return false;
    if (filters.location && !r.locations.some((l) => l.locationId === filters.location)) return false;
    if (filters.status === "attention" && !["out", "critical", "reorder"].includes(r.stock)) return false;
    if (filters.status === "out" && r.stock !== "out") return false;
    if (filters.status === "low" && !["critical", "reorder", "early"].includes(r.stock)) return false;
    return true;
  });
  const counts = {
    all: all.length,
    out: all.filter((r) => r.stock === "out").length,
    low: all.filter((r) => ["critical", "reorder", "early"].includes(r.stock)).length,
    attention: all.filter((r) => ["out", "critical", "reorder"].includes(r.stock)).length,
  };
  return { rows, counts, categories: categories.filter((c) => isWithin(within, c.id)), locations };
}

// ─── Item ───────────────────────────────────────────────────────────────────

export async function getItemDetail(organizationId: string, id: string, within: Within = null) {
  const item = await prisma.inventoryItem.findFirst({
    where: { id, organizationId, ...(within ? { categoryId: { in: [...within] } } : {}) },
    include: {
      category: { select: { id: true, name: true } },
      baseUnit: { select: { id: true, name: true, plural: true, allowsFraction: true } },
      responsibleDepartment: { select: { id: true, name: true } },
      mergedInto: { select: { id: true, name: true } },
      units: { include: { unit: { select: { id: true, name: true, plural: true } } }, orderBy: { factor: "asc" } },
      suppliers: { include: { supplier: { select: { id: true, name: true, leadTimeDays: true, isActive: true } } }, orderBy: [{ isPreferred: "desc" }] },
      documents: { include: { storedFile: { select: { fileName: true, fileSize: true, mimeType: true } } }, orderBy: { createdAt: "desc" } },
      balances: { select: { locationId: true, batchId: true, onHand: true, reserved: true } },
    },
  });
  if (!item) return null;
  const [categories, policies, tree, settings, lines, lineCount, fields] = await Promise.all([
    listCategories(organizationId),
    listPolicies(organizationId, { itemId: item.id }),
    listLocationTree(organizationId),
    prisma.inventoryLocationSetting.findMany({ where: { organizationId }, select: { locationId: true, holdsStock: true, isDefault: true } }),
    prisma.inventoryTransactionLine.findMany({
      where: { itemId: item.id, transaction: { organizationId, status: "POSTED" } },
      orderBy: [{ transaction: { postedAt: "desc" } }, { lineNo: "asc" }],
      take: 25,
      select: {
        id: true,
        quantity: true,
        fromLocationId: true,
        toLocationId: true,
        unitCost: true,
        transaction: {
          select: {
            id: true,
            number: true,
            type: true,
            occurredAt: true,
            reason: true,
            reversesId: true,
            recipientText: true,
            recipientEmployee: { select: { firstName: true, lastName: true, preferredName: true } },
            recipientDepartment: { select: { name: true } },
            recipientAsset: { select: { assetNumber: true, description: true, manufacturer: true, modelName: true } },
            recipientLocation: { select: { name: true } },
          },
        },
      },
    }),
    prisma.inventoryTransactionLine.count({ where: { itemId: item.id } }),
    listFieldDefinitions(organizationId),
  ]);
  const chain = categoryChain(item.categoryId, categories);
  const resolved = resolveLevels(policies, { id: item.id, categoryChain: chain });
  const settingFor = new Map(settings.map((s) => [s.locationId, s]));
  const byLocation = new Map<string, { onHand: number; reserved: number }>();
  for (const b of item.balances) {
    const cur = byLocation.get(b.locationId) ?? { onHand: 0, reserved: 0 };
    cur.onHand += num0(b.onHand);
    cur.reserved += num0(b.reserved);
    byLocation.set(b.locationId, cur);
  }
  const stock = [...byLocation]
    .filter(([, v]) => v.onHand !== 0 || v.reserved !== 0)
    .map(([locationId, v]) => {
      const own = policies.find((p) => p.itemId === item.id && p.locationId === locationId);
      const lv = own ? resolveLevels(policies, { id: item.id, categoryChain: chain }, locationId) : null;
      return {
        locationId,
        path: locationPathLabel(locationId, tree),
        onHand: v.onHand,
        reserved: v.reserved,
        available: v.onHand - v.reserved,
        levels: lv?.levels ?? null,
        status: lv ? stockStatus(v.onHand - v.reserved, lv.levels) : null,
        holdsStock: settingFor.get(locationId)?.holdsStock ?? false,
      };
    })
    .sort((a, b) => b.onHand - a.onHand);
  const onHand = stock.reduce((n, s) => n + s.onHand, 0);
  const reserved = stock.reduce((n, s) => n + s.reserved, 0);
  const available = onHand - reserved;
  const lastCost = lines.find((l) => l.unitCost !== null && l.transaction.type === "RECEIPT")?.unitCost ?? null;

  const where = (locationId: string | null) => (locationId ? locationPathLabel(locationId, tree) : null);
  const movements = lines.map((l) => {
    const t = l.transaction;
    const type = isTransactionType(t.type) ? t.type : null;
    const toWhom = issueTargetLabel(t);
    const sign = l.toLocationId && !l.fromLocationId ? 1 : l.fromLocationId && !l.toLocationId ? -1 : 0;
    return {
      id: l.id,
      transactionId: t.id,
      number: t.number,
      label: t.reversesId ? "Reversal" : type ? TRANSACTION_LABELS[type] : t.type,
      type: t.type,
      occurredAt: t.occurredAt,
      quantity: num0(l.quantity),
      sign,
      from: where(l.fromLocationId),
      to: where(l.toLocationId),
      toWhom,
      reason: t.reason,
      unitCost: num(l.unitCost),
    };
  });

  const [facts, onOrders] = await Promise.all([loadUseFacts(organizationId, item.id), loadOnOrder(organizationId, item.id)]);
  const use = facts.get(item.id);
  const onOrder = onOrders.get(item.id) ?? null;
  const advice = use ? orderAdvice({ available, coming: comingOf(onOrder), levels: resolved.levels, facts: use, unit: item.baseUnit, today: todayIsoDate() }) : null;
  return {
    item: {
      ...item,
      attributes: (item.attributes ?? {}) as Record<string, unknown>,
      categoryPath: categories.find((c) => c.id === item.categoryId)?.path ?? item.category.name,
      lookedAfterBy: categories.find((c) => c.id === item.categoryId)?.lookedAfterBy?.name ?? null,
      units: item.units.map((u) => ({ id: u.id, unitId: u.unitId, name: u.unit.name, plural: u.unit.plural, factor: num0(u.factor), barcode: u.barcode, isDefault: u.isDefault })),
      suppliers: item.suppliers.map((s) => ({ ...s, lastPrice: num(s.lastPrice) })),
    },
    onHand,
    reserved,
    available,
    levels: resolved.levels,
    levelSource: resolved.source as LevelSource,
    ownLevels: policies.find((p) => p.itemId === item.id && !p.locationId) ?? null,
    locationLevels: policies.filter((p) => p.itemId === item.id && p.locationId),
    status: statusWithAdvice(stockStatus(available, resolved.levels), resolved.levels, advice),
    suggested: advice?.amount ?? null,
    advice,
    onOrder,
    stock,
    movements,
    hasMovements: lineCount > 0,
    lastCost: num(lastCost),
    fields: fields.filter((f) => f.isActive && (!f.categoryId || chain.includes(f.categoryId))),
  };
}

export type ItemDetail = NonNullable<Awaited<ReturnType<typeof getItemDetail>>>;

/** Everything the item form needs. */
export async function getItemFormOptions(organizationId: string) {
  const [categories, units, suppliers, locations, departments, fields] = await Promise.all([
    listCategories(organizationId),
    listUnits(organizationId),
    listSuppliers(organizationId),
    listStockLocations(organizationId),
    prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listFieldDefinitions(organizationId),
  ]);
  return {
    categories: categories.filter((c) => c.isActive).map((c) => ({ id: c.id, label: c.path })),
    units: units.filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name, code: u.code, allowsFraction: u.allowsFraction })),
    suppliers: suppliers.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name })),
    locations: locations.map((l) => ({ id: l.locationId, label: l.path, isDefault: l.isDefault })),
    departments,
    fields: fields.filter((f) => f.isActive).map((f) => ({ ...f, options: Array.isArray(f.options) ? (f.options as string[]) : [] })),
    categoryChains: Object.fromEntries(categories.map((c) => [c.id, categoryChain(c.id, categories)])),
  };
}

export type ItemFormOptions = Awaited<ReturnType<typeof getItemFormOptions>>;

/** History of an item's record (not its stock): from the audit trail. */
export async function getItemHistory(organizationId: string, itemId: string) {
  return prisma.auditEvent.findMany({
    where: { organizationId, entityType: "InventoryItem", entityId: itemId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, action: true, description: true, createdAt: true, user: { select: { firstName: true, lastName: true } } },
  });
}

/** Items a duplicate can be merged into: in use, counted in the same unit. */
export async function listMergeCandidates(organizationId: string, itemId: string, baseUnitId: string) {
  const items = await prisma.inventoryItem.findMany({
    where: { organizationId, status: "ACTIVE", baseUnitId, id: { not: itemId } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, sku: true },
  });
  return items.map((i) => ({ id: i.id, label: `${i.name} (${i.sku})` }));
}
