import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { userNames } from "@/src/lib/user-names";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";
import {
  listStores,
  loadItemFacts,
  loadOnHand,
  lowStockLines,
  stockKey,
  loadMachinesForFits,
  toMachineRow,
  USAGE_WINDOW_DAYS,
  type ItemFacts,
  type MachineRow,
} from "@/src/modules/consumables/data/stock-facts";
import {
  fitMatches,
  remainingByReceipt,
  swapYield,
  type FitRule,
  type MovementKind,
} from "@/src/modules/consumables/lib/consumable-rules";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const dateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export async function listCategories(organizationId: string, includeInactive = false) {
  return prisma.consumableCategory.findMany({
    where: { organizationId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, hasColour: true, hasYield: true, isActive: true, _count: { select: { items: true } } },
  });
}

export async function listSuppliers(organizationId: string, includeInactive = false) {
  return prisma.supplier.findMany({
    where: { organizationId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      contactName: true,
      phone: true,
      email: true,
      website: true,
      leadTimeDays: true,
      notes: true,
      isActive: true,
      _count: { select: { itemLinks: true, orders: true } },
    },
  });
}

// ─── Movement rows (shared by the ledger, item and machine pages) ────────────

const MOVEMENT_SELECT = {
  id: true,
  kind: true,
  quantity: true,
  unitCost: true,
  reference: true,
  meterReading: true,
  expiresOn: true,
  reason: true,
  note: true,
  ticketId: true,
  transferId: true,
  occurredAt: true,
  createdByUserId: true,
  itemId: true,
  item: { select: { name: true, unit: true, colour: true } },
  location: { select: { id: true, name: true } },
  supplier: { select: { name: true } },
  employee: { select: { id: true, firstName: true, lastName: true } },
  department: { select: { name: true } },
  asset: {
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
  },
  orderLine: { select: { order: { select: { id: true, number: true } } } },
} satisfies Prisma.ConsumableMovementSelect;

type MovementRecord = Prisma.ConsumableMovementGetPayload<{ select: typeof MOVEMENT_SELECT }>;

export type MovementRow = {
  id: string;
  kind: MovementKind;
  quantity: number;
  unitCost: number | null;
  occurredAt: string;
  itemId: string;
  itemName: string;
  unit: string;
  colour: string | null;
  storeName: string;
  storeId: string;
  /** Machine, person, department, supplier or store the stock went to or came from. */
  counterpart: string | null;
  counterpartHref: string | null;
  departmentName: string | null;
  reference: string | null;
  orderHref: string | null;
  orderNumber: string | null;
  meterReading: number | null;
  expiresOn: string | null;
  reason: string | null;
  note: string | null;
  ticketId: string | null;
  byName: string | null;
};

function toMovementRow(m: MovementRecord, names: Map<string, string>): MovementRow {
  const machine = m.asset ? toMachineRow(m.asset) : null;
  let counterpart: string | null = null;
  let counterpartHref: string | null = null;
  if (machine) {
    counterpart = `${machine.label} · ${machine.assetNumber}`;
    counterpartHref = `/assets/${machine.id}?section=consumables`;
  } else if (m.employee) {
    counterpart = `${m.employee.firstName} ${m.employee.lastName}`;
    counterpartHref = `/people/employees/${m.employee.id}`;
  } else if (m.department && m.kind === "ISSUE") {
    counterpart = m.department.name;
  } else if (m.supplier) {
    counterpart = m.supplier.name;
  }
  return {
    id: m.id,
    kind: m.kind as MovementKind,
    quantity: m.quantity,
    unitCost: m.unitCost === null ? null : Number(m.unitCost),
    occurredAt: m.occurredAt.toISOString(),
    itemId: m.itemId,
    itemName: m.item.name,
    unit: m.item.unit,
    colour: m.item.colour,
    storeName: m.location.name,
    storeId: m.location.id,
    counterpart,
    counterpartHref,
    departmentName: m.department?.name ?? null,
    reference: m.reference,
    orderHref: m.orderLine ? `/assets/consumables/orders/${m.orderLine.order.id}` : null,
    orderNumber: m.orderLine?.order.number ?? null,
    meterReading: m.meterReading,
    expiresOn: dateOnly(m.expiresOn),
    reason: m.reason,
    note: m.note,
    ticketId: m.ticketId,
    byName: names.get(m.createdByUserId) ?? null,
  };
}

/**
 * Movement rows. A movement that names a machine the viewer may not see in
 * the asset register still shows, without the machine.
 */
export async function loadMovements(
  organizationId: string,
  where: Prisma.ConsumableMovementWhereInput,
  take = 200,
): Promise<MovementRow[]> {
  const rows = await prisma.consumableMovement.findMany({
    where: { organizationId, ...where },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    take,
    select: MOVEMENT_SELECT,
  });
  const assetIds = [...new Set(rows.flatMap((r) => (r.asset ? [r.asset.id] : [])))];
  const visible = assetIds.length
    ? new Set(
        (
          await prisma.asset.findMany({
            where: { AND: [await assetWhereFor("view"), { id: { in: assetIds } }] },
            select: { id: true },
          })
        ).map((a) => a.id),
      )
    : new Set<string>();
  const names = await userNames(rows.map((r) => r.createdByUserId));
  return rows.map((r) =>
    toMovementRow(r.asset && !visible.has(r.asset.id) ? { ...r, asset: null } : r, names),
  );
}

export type MovementFilters = {
  itemId?: string;
  locationId?: string;
  kind?: string;
  assetId?: string;
  from?: string;
  to?: string;
};

export async function listMovements(organizationId: string, filters: MovementFilters) {
  const where: Prisma.ConsumableMovementWhereInput = {
    ...(filters.itemId ? { itemId: filters.itemId } : {}),
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.assetId ? { assetId: filters.assetId } : {}),
    ...(filters.from || filters.to
      ? {
          occurredAt: {
            ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00Z`) } : {}),
            ...(filters.to ? { lte: new Date(`${filters.to}T23:59:59Z`) } : {}),
          },
        }
      : {}),
  };
  return loadMovements(organizationId, where, 500);
}

// ─── Overview ────────────────────────────────────────────────────────────────

export async function getConsumablesOverview(organizationId: string) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const lastMonthStart = new Date(monthStart);
  lastMonthStart.setUTCMonth(lastMonthStart.getUTCMonth() - 1);

  const [{ items, stores }, categories, recent, issuedThisMonth, issuedLastMonth, openOrders] = await Promise.all([
    loadItemFacts(organizationId, { withMachines: true }),
    listCategories(organizationId),
    loadMovements(organizationId, {}, 6),
    prisma.consumableMovement.findMany({
      where: { organizationId, kind: { in: ["ISSUE", "RETURN"] }, occurredAt: { gte: monthStart } },
      select: { itemId: true, quantity: true, unitCost: true },
    }),
    prisma.consumableMovement.findMany({
      where: { organizationId, kind: { in: ["ISSUE", "RETURN"] }, occurredAt: { gte: lastMonthStart, lt: monthStart } },
      select: { itemId: true, quantity: true, unitCost: true },
    }),
    prisma.consumableOrder.count({ where: { organizationId, status: { in: ["SUBMITTED", "APPROVED", "ORDERED"] } } }),
  ]);
  const cost = new Map(items.map((i) => [i.id, i.unitCost]));
  // The cost stamped on the day it went out; the average now for older rows without one.
  const value = (rows: { itemId: string; quantity: number; unitCost: unknown }[]) =>
    rows.reduce((sum, r) => sum + -r.quantity * (r.unitCost == null ? (cost.get(r.itemId) ?? 0) : Number(r.unitCost)), 0);
  const units = (rows: { quantity: number }[]) => rows.reduce((sum, r) => sum - r.quantity, 0);
  const low = lowStockLines(items);
  return {
    items,
    stores,
    categories,
    recent,
    openOrders,
    kpis: {
      items: items.length,
      low: items.filter((i) => i.status === "low").length,
      out: items.filter((i) => i.status === "out" && !i.vendorSupplied).length,
      reorder: items.reduce((n, i) => n + i.stores.filter((s) => s.reorder).length, 0),
      issuedUnits: units(issuedThisMonth),
      issuedValue: value(issuedThisMonth),
      lastMonthValue: value(issuedLastMonth),
      stockValue: items.reduce((sum, i) => sum + Math.max(0, i.onHand) * (i.unitCost ?? 0), 0),
      lowLines: low.length,
    },
    runningOut: items
      .filter((i) => i.coverDays !== null && !i.vendorSupplied)
      .sort((a, b) => (a.coverDays ?? 0) - (b.coverDays ?? 0))
      .slice(0, 5),
  };
}

// ─── One item ────────────────────────────────────────────────────────────────

export async function getConsumableItem(organizationId: string, itemId: string) {
  const { items, stores, machines } = await loadItemFacts(organizationId, {
    itemIds: [itemId],
    includeInactive: true,
    withMachines: true,
  });
  const item = items[0];
  if (!item) return null;
  const yearStart = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
  const monthsBack = new Date();
  monthsBack.setUTCDate(1);
  monthsBack.setUTCHours(0, 0, 0, 0);
  monthsBack.setUTCMonth(monthsBack.getUTCMonth() - 11);
  const [record, movements, usageRows, receipts, settings] = await Promise.all([
    prisma.consumableItem.findFirst({
      where: { id: itemId, organizationId },
      select: {
        notes: true,
        standardCost: true,
        createdAt: true,
        category: { select: { id: true, name: true, hasColour: true, hasYield: true } },
        suppliers: {
          orderBy: [{ isPreferred: "desc" }, { createdAt: "asc" }],
          select: {
            id: true,
            supplierPartNumber: true,
            price: true,
            isPreferred: true,
            supplier: { select: { id: true, name: true, leadTimeDays: true, phone: true, email: true } },
          },
        },
        fits: {
          orderBy: { createdAt: "asc" },
          select: { id: true, assetId: true, manufacturer: true, modelName: true, asset: { select: { assetNumber: true } } },
        },
      },
    }),
    loadMovements(organizationId, { itemId }, 50),
    prisma.consumableMovement.findMany({
      where: { organizationId, itemId, kind: { in: ["ISSUE", "RETURN"] }, occurredAt: { gte: monthsBack } },
      select: { quantity: true, occurredAt: true, assetId: true },
    }),
    prisma.consumableMovement.findMany({
      where: { organizationId, itemId, kind: "RECEIVE" },
      orderBy: { occurredAt: "desc" },
      select: { quantity: true, unitCost: true, expiresOn: true, occurredAt: true, supplier: { select: { name: true } } },
    }),
    getConsumablesSettings(organizationId),
  ]);
  if (!record) return null;

  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(monthsBack);
    d.setUTCMonth(d.getUTCMonth() + i);
    return { key: d.toISOString().slice(0, 7), label: MONTHS[d.getUTCMonth()], used: 0 };
  });
  for (const row of usageRows) {
    const bucket = months.find((m) => m.key === row.occurredAt.toISOString().slice(0, 7));
    if (bucket) bucket.used -= row.quantity;
  }
  const fitMachines = machines.filter((m) => item.fits.some((f) => fitMatches(f, m)));
  const byMachine = new Map<string, { thisYear: number; last: Date | null }>();
  const yearRows = await prisma.consumableMovement.findMany({
    where: { organizationId, itemId, kind: "ISSUE", assetId: { in: fitMachines.map((m) => m.id) } },
    orderBy: { occurredAt: "desc" },
    select: { assetId: true, quantity: true, occurredAt: true },
  });
  for (const row of yearRows) {
    if (!row.assetId) continue;
    const entry = byMachine.get(row.assetId) ?? { thisYear: 0, last: null };
    if (row.occurredAt >= yearStart) entry.thisYear -= row.quantity;
    if (!entry.last) entry.last = row.occurredAt;
    byMachine.set(row.assetId, entry);
  }

  const expiring = item.tracksExpiry
    ? remainingByReceipt(
        receipts.map((r) => ({
          quantity: r.quantity,
          expiresOn: dateOnly(r.expiresOn),
          occurredAt: r.occurredAt.toISOString(),
          unitCost: r.unitCost === null ? null : Number(r.unitCost),
        })),
        item.onHand,
      )
    : [];

  return {
    item,
    stores,
    allStores: stores,
    settings,
    category: record.category,
    notes: record.notes,
    standardCost: record.standardCost === null ? null : Number(record.standardCost),
    suppliers: record.suppliers.map((s) => ({
      id: s.id,
      supplierId: s.supplier.id,
      name: s.supplier.name,
      partNumber: s.supplierPartNumber,
      price: s.price === null ? null : Number(s.price),
      isPreferred: s.isPreferred,
      leadTimeDays: s.supplier.leadTimeDays,
      phone: s.supplier.phone,
      email: s.supplier.email,
    })),
    priceHistory: receipts
      .filter((r) => r.unitCost !== null)
      .slice(0, 12)
      .map((r) => ({ at: r.occurredAt.toISOString(), price: Number(r.unitCost), supplier: r.supplier?.name ?? null, quantity: r.quantity })),
    fits: record.fits.map((f) => ({
      id: f.id,
      label: f.assetId ? `This machine only · ${f.asset?.assetNumber ?? "removed"}` : [f.manufacturer, f.modelName].filter(Boolean).join(" "),
      oneMachine: Boolean(f.assetId),
    })),
    machines: fitMachines.map((m) => ({
      ...m,
      thisYear: byMachine.get(m.id)?.thisYear ?? 0,
      lastIssued: iso(byMachine.get(m.id)?.last ?? null),
    })),
    months,
    movements,
    expiring,
  };
}

// ─── A machine's consumables (the asset page tab) ────────────────────────────

export async function getMachineConsumables(organizationId: string, asset: { id: string; manufacturer: string | null; modelName: string | null }) {
  const fits = await prisma.consumableFit.findMany({
    where: {
      organizationId,
      OR: [{ assetId: asset.id }, ...(asset.modelName ? [{ assetId: null, modelName: { not: null } }] : [])],
    },
    select: { id: true, itemId: true, assetId: true, manufacturer: true, modelName: true },
  });
  const matching = fits.filter((f) => fitMatches(f, asset));
  const issuedIds = await prisma.consumableMovement.findMany({
    where: { organizationId, assetId: asset.id },
    distinct: ["itemId"],
    select: { itemId: true },
  });
  const itemIds = [...new Set([...matching.map((f) => f.itemId), ...issuedIds.map((m) => m.itemId)])];
  if (itemIds.length === 0) return { items: [], swaps: [], totals: { units: 0, cost: 0 }, costPerPage: null, colourMix: [], fits: [] };

  const yearStart = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
  const [{ items }, issues, settings] = await Promise.all([
    loadItemFacts(organizationId, { itemIds, includeInactive: true }),
    prisma.consumableMovement.findMany({
      where: { organizationId, assetId: asset.id, kind: { in: ["ISSUE", "RETURN"] } },
      orderBy: { occurredAt: "asc" },
      select: { id: true, itemId: true, kind: true, quantity: true, occurredAt: true, meterReading: true, createdByUserId: true },
    }),
    getConsumablesSettings(organizationId),
  ]);
  const names = await userNames(issues.map((i) => i.createdByUserId));
  const byId = new Map(items.map((i) => [i.id, i]));

  // Swaps: each issue of an item compared with the previous issue of the same item.
  const lastReading = new Map<string, number | null>();
  const swaps = issues
    .filter((m) => m.kind === "ISSUE")
    .map((m) => {
      const item = byId.get(m.itemId);
      const prev = lastReading.has(m.itemId) ? lastReading.get(m.itemId)! : null;
      lastReading.set(m.itemId, m.meterReading ?? null);
      const result = swapYield(prev, m.meterReading, item?.ratedYield ?? null, settings.earlySwapPercent);
      return {
        id: m.id,
        at: m.occurredAt.toISOString(),
        itemId: m.itemId,
        itemName: item?.name ?? "Removed item",
        colour: item?.colour ?? null,
        quantity: -m.quantity,
        meterReading: m.meterReading,
        pagesOnLast: result?.pages ?? null,
        ratedYield: item?.ratedYield ?? null,
        early: result?.early ?? false,
        byName: names.get(m.createdByUserId) ?? null,
      };
    })
    .reverse();

  const perItem = items.map((item) => {
    const rows = issues.filter((m) => m.itemId === item.id);
    const issuesOnly = rows.filter((m) => m.kind === "ISSUE");
    const thisYear = rows.filter((m) => m.occurredAt >= yearStart).reduce((n, m) => n - m.quantity, 0);
    const last = issuesOnly.at(-1)?.occurredAt ?? null;
    // Typical gap between swaps, for "next due".
    const gaps: number[] = [];
    for (let i = 1; i < issuesOnly.length; i += 1) {
      gaps.push((issuesOnly[i].occurredAt.getTime() - issuesOnly[i - 1].occurredAt.getTime()) / 86_400_000);
    }
    const typical = gaps.length ? Math.round(gaps.slice(-4).reduce((a, b) => a + b, 0) / Math.min(gaps.length, 4)) : null;
    const fit = matching.find((f) => f.itemId === item.id);
    return {
      item,
      linkedBy: fit ? (fit.assetId ? "This machine" : `Model ${[fit.manufacturer, fit.modelName].filter(Boolean).join(" ")}`) : "Issued before",
      fitId: fit?.id ?? null,
      thisYear,
      costThisYear: thisYear * (item.unitCost ?? 0),
      lastIssued: iso(last),
      typicalDays: typical,
      nextDue: last && typical ? new Date(last.getTime() + typical * 86_400_000).toISOString() : null,
    };
  });

  const readings = issues.filter((m) => m.meterReading !== null && m.occurredAt >= yearStart).map((m) => m.meterReading!);
  const pagesThisYear = readings.length >= 2 ? Math.max(...readings) - Math.min(...readings) : null;
  const costThisYear = perItem.reduce((sum, p) => sum + p.costThisYear, 0);
  const colourMix = ["BLACK", "CYAN", "MAGENTA", "YELLOW", "COLOUR"]
    .map((colour) => ({ colour, count: perItem.filter((p) => p.item.colour === colour).reduce((n, p) => n + p.thisYear, 0) }))
    .filter((c) => c.count > 0);

  return {
    items: perItem,
    swaps: swaps.slice(0, 30),
    totals: { units: perItem.reduce((n, p) => n + p.thisYear, 0), cost: costThisYear },
    costPerPage: pagesThisYear && pagesThisYear > 0 ? costThisYear / pagesThisYear : null,
    colourMix,
    fits: matching,
  };
}

// ─── Options for the issue / receive / adjust forms ──────────────────────────

export type StockFormItem = {
  id: string;
  name: string;
  partNumber: string | null;
  barcode: string | null;
  unit: string;
  colour: string | null;
  categoryName: string;
  unitCost: number | null;
  preferredSupplierId: string | null;
  preferredPrice: number | null;
  tracksExpiry: boolean;
  onHand: Record<string, number>;
  /** Low level per store (0 = none). */
  low: Record<string, number>;
};

export type StockFormMachine = MachineRow & { itemIds: string[]; lastByItem: Record<string, string> };

export async function getStockFormOptions(organizationId: string) {
  const { items, stores, machines } = await loadItemFacts(organizationId, { withMachines: true });
  const [people, departments, suppliers, kits] = await Promise.all([
    // board-allowed: supplies can be handed to Board members, as assets can.
    prisma.employee.findMany({
      where: { organizationId, deletedAt: null, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, employeeNumber: true, department: { select: { name: true } } },
    }),
    prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listSuppliers(organizationId),
    prisma.consumableKit.findMany({
      where: { organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, lines: { select: { itemId: true, quantity: true } } },
    }),
  ]);
  const lastIssues = machines.length
    ? await prisma.consumableMovement.findMany({
        where: { organizationId, kind: "ISSUE", assetId: { in: machines.map((m) => m.id) } },
        orderBy: { occurredAt: "desc" },
        distinct: ["assetId", "itemId"],
        select: { assetId: true, itemId: true, occurredAt: true },
      })
    : [];
  const formItems: StockFormItem[] = items.map((i) => ({
    id: i.id,
    name: i.name,
    partNumber: i.partNumber,
    barcode: i.barcode,
    unit: i.unit,
    colour: i.colour,
    categoryName: i.categoryName,
    unitCost: i.unitCost,
    preferredSupplierId: i.preferredSupplierId,
    preferredPrice: i.preferredPrice,
    tracksExpiry: i.tracksExpiry,
    onHand: Object.fromEntries(i.stores.map((s) => [s.locationId, s.onHand])),
    low: Object.fromEntries(i.stores.map((s) => [s.locationId, s.levels?.lowLevel ?? 0])),
  }));
  const formMachines: StockFormMachine[] = machines.map((m) => ({
    ...m,
    itemIds: items.filter((i) => i.fits.some((f) => fitMatches(f, m))).map((i) => i.id),
    lastByItem: Object.fromEntries(
      lastIssues.filter((l) => l.assetId === m.id).map((l) => [l.itemId, l.occurredAt.toISOString()]),
    ),
  }));
  return {
    items: formItems,
    stores,
    machines: formMachines,
    people: people.map((p) => ({
      id: p.id,
      name: `${p.firstName} ${p.lastName}`,
      detail: [p.employeeNumber, p.department?.name].filter(Boolean).join(" · "),
    })),
    departments,
    suppliers: suppliers.map((s) => ({ id: s.id, name: s.name })),
    kits: kits.map((k) => ({ id: k.id, name: k.name, lines: k.lines })),
  };
}

export type StockFormOptions = Awaited<ReturnType<typeof getStockFormOptions>>;

/** Items and their stock in one store, for the levels editor. */
export async function getLevelsEditor(organizationId: string, locationId: string | null) {
  const stores = await listStores(organizationId);
  const store = stores.find((s) => s.locationId === locationId) ?? stores[0] ?? null;
  if (!store) return { stores, store: null, rows: [] as never[] };
  const since = new Date(Date.now() - USAGE_WINDOW_DAYS * 86_400_000);
  const [items, onHand, usage] = await Promise.all([
    prisma.consumableItem.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        unit: true,
        colour: true,
        vendorSupplied: true,
        category: { select: { name: true } },
        levels: { where: { locationId: store.locationId } },
        suppliers: { where: { isPreferred: true }, take: 1, select: { supplier: { select: { leadTimeDays: true } } } },
      },
    }),
    loadOnHand(organizationId, { locationId: store.locationId }),
    prisma.consumableMovement.groupBy({
      by: ["itemId"],
      where: { organizationId, locationId: store.locationId, kind: { in: ["ISSUE", "RETURN"] }, occurredAt: { gte: since } },
      _sum: { quantity: true },
    }),
  ]);
  const used = new Map(usage.map((u) => [u.itemId, -(u._sum.quantity ?? 0)]));
  return {
    stores,
    store,
    rows: items.map((item) => ({
      id: item.id,
      name: item.name,
      unit: item.unit,
      colour: item.colour,
      vendorSupplied: item.vendorSupplied,
      categoryName: item.category.name,
      onHand: onHand.get(stockKey(item.id, store.locationId)) ?? 0,
      used90: used.get(item.id) ?? 0,
      leadTimeDays: item.suppliers[0]?.supplier.leadTimeDays ?? null,
      level: item.levels[0]
        ? {
            lowLevel: item.levels[0].lowLevel,
            reorderPoint: item.levels[0].reorderPoint,
            maxLevel: item.levels[0].maxLevel,
            reorderMode: item.levels[0].reorderMode,
            reorderQty: item.levels[0].reorderQty,
            alertsOn: item.levels[0].alertsOn,
            shelf: item.levels[0].shelf,
          }
        : null,
    })),
  };
}

export type { ItemFacts };

/**
 * Machine models in the register (printers first), for linking supplies by
 * model. Read with the viewer's asset scope.
 */
export async function listRegisterModels(organizationId: string) {
  const assets = await prisma.asset.findMany({
    where: { AND: [await assetWhereFor("view"), { organizationId, archivedAt: null, modelName: { not: null } }] },
    select: { id: true, assetNumber: true, assetType: true, manufacturer: true, modelName: true, computerName: true, description: true, location: { select: { name: true } } },
  });
  const groups = new Map<string, { manufacturer: string | null; modelName: string; count: number; printer: boolean }>();
  for (const a of assets) {
    const key = `${(a.manufacturer ?? "").trim().toLowerCase()}|${(a.modelName ?? "").trim().toLowerCase()}`;
    const g = groups.get(key) ?? { manufacturer: a.manufacturer?.trim() || null, modelName: a.modelName!.trim(), count: 0, printer: false };
    g.count += 1;
    g.printer ||= a.assetType === "PRINTER";
    groups.set(key, g);
  }
  const models = [...groups.values()].sort(
    (x, y) => Number(y.printer) - Number(x.printer) || `${x.manufacturer} ${x.modelName}`.localeCompare(`${y.manufacturer} ${y.modelName}`),
  );
  const machines = assets
    .filter((a) => a.assetType === "PRINTER")
    .map((a) => ({
      id: a.id,
      label: `${a.computerName?.trim() || a.description?.trim() || [a.manufacturer, a.modelName].filter(Boolean).join(" ")} · ${a.assetNumber}${a.location ? ` · ${a.location.name}` : ""}`,
    }))
    .sort((x, y) => x.label.localeCompare(y.label));
  return { models: models.map(({ printer: _printer, ...m }) => m), machines };
}

/**
 * Stocked supplies that no other working machine (that the viewer can see)
 * takes. Shown when a machine is disposed, so they can be used up, moved or
 * written off rather than sit on the shelf.
 */
export async function suppliesOnlyForMachine(
  organizationId: string,
  assetId: string,
  items: { id: string; name: string; onHand: number; isActive: boolean; fits: FitRule[] }[],
): Promise<{ id: string; name: string; onHand: number }[]> {
  const stocked = items.filter((i) => i.isActive && i.onHand > 0 && i.fits.length > 0);
  const lonely = await Promise.all(
    stocked.map(async (item) => {
      const machines = await loadMachinesForFits(organizationId, item.fits);
      return machines.some((m) => m.id !== assetId) ? null : { id: item.id, name: item.name, onHand: item.onHand };
    }),
  );
  return lonely.filter((x): x is { id: string; name: string; onHand: number } => x !== null);
}
