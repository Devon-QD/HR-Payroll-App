import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { locationPathLabel } from "@/src/modules/assets/lib/location-tree";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { categoryChain, listCategories, listLocationTree, listPolicies, listStockLocations, listSuppliers } from "@/src/modules/inventory/data/get-inventory";
import { isTransactionType, TRANSACTION_LABELS, TRANSACTION_TYPES, type TransactionType } from "@/src/modules/inventory/lib/ledger-rules";
import { modelLabel, ruleFitsAsset } from "@/src/modules/inventory/lib/fits";
import { colourOf, equipmentTypeOf, isColourField, issueTargetLabel, recordedAssetLabel } from "@/src/modules/inventory/lib/issue-chain";
import { resolveLevels, type Levels } from "@/src/modules/inventory/lib/levels";
import type { MovementKind } from "@/src/modules/inventory/lib/movements";
import type { Within } from "@/src/modules/inventory/lib/stock-registers";

/** Lines a person limited to some categories may see. */
const lineWithin = (within: Within): Prisma.InventoryTransactionLineWhereInput => (within ? { item: { categoryId: { in: [...within] } } } : {});

const num = (v: { toString(): string } | null | undefined): number | null => (v === null || v === undefined ? null : Number(v.toString()));
const num0 = (v: { toString(): string } | null | undefined): number => num(v) ?? 0;

// ─── Form options ───────────────────────────────────────────────────────────

export type MovementItemOption = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  brand: string | null;
  model: string | null;
  categoryPath: string;
  tracksBatches: boolean;
  tracksExpiry: boolean;
  baseUnit: { id: string; name: string; plural: string | null; allowsFraction: boolean };
  /** Pack sizes: one of these = `factor` base units. */
  packs: { unitId: string; name: string; plural: string | null; factor: number; barcode: string | null }[];
  /** By location and batch: available = on hand − reserved. */
  stock: { locationId: string; batchId: string | null; onHand: number; available: number }[];
  batches: { id: string; batchNumber: string; expiresOn: string | null }[];
  levels: Levels | null;
  preferredSupplierId: string | null;
  /** From the item's colour field (Inventory settings → custom fields), if it has one. */
  colour: string | null;
};

export type MovementOptions = {
  items: MovementItemOption[];
  locations: { id: string; path: string; isDefault: boolean }[];
  suppliers: { id: string; name: string }[];
  /** With each person's department, which an issue to them starts with. */
  employees: { id: string; label: string; departmentId: string | null }[];
  departments: { id: string; label: string }[];
  /** Machines, with where each one is and the stock items that fit it, so Issue can narrow by place. */
  assets: MovementAssetOption[];
  places: { id: string; label: string }[];
};

export type MovementAssetOption = {
  id: string;
  label: string;
  /** "AST-000014" and "HP Colour LaserJet M454" on their own, for the quick screen. */
  assetNumber: string;
  model: string | null;
  /** Who holds it, if anyone. */
  holder: string | null;
  placeId: string | null;
  place: string | null;
  fits: string[];
  /** For the type → brand → machine choice on Issue. */
  categoryId: string | null;
  categoryName: string | null;
  assetType: string;
  manufacturer: string | null;
  /** The machine's department, which an issue to it starts with. */
  departmentId: string | null;
};

/**
 * Everything the receive / issue / move / take-back forms choose from. With a
 * limit: only items in those categories, and only machines the person may see
 * or that one of those items fits.
 */
export async function getMovementOptions(
  organizationId: string,
  kind: MovementKind,
  limit: { within: Within; visibleAssets: Prisma.AssetWhereInput } = { within: null, visibleAssets: {} },
): Promise<MovementOptions> {
  const { within } = limit;
  const seen = within ? new Set((await prisma.asset.findMany({ where: { AND: [{ organizationId, archivedAt: null }, limit.visibleAssets] }, select: { id: true } })).map((a) => a.id)) : null;
  const wantsRecipients = kind === "issue" || kind === "return";
  const [items, categories, policies, stockLocations, suppliers, employees, departments, assets, tree, fitRules, fieldDefs] = await Promise.all([
    prisma.inventoryItem.findMany({
      where: { organizationId, status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        brand: true,
        model: true,
        categoryId: true,
        tracksBatches: true,
        tracksExpiry: true,
        baseUnit: { select: { id: true, name: true, plural: true, allowsFraction: true } },
        units: { orderBy: { factor: "asc" }, select: { unitId: true, factor: true, barcode: true, unit: { select: { name: true, plural: true } } } },
        balances: { where: { OR: [{ onHand: { not: 0 } }, { reserved: { not: 0 } }] }, select: { locationId: true, batchId: true, onHand: true, reserved: true } },
        batches: { orderBy: [{ expiresOn: "asc" }, { batchNumber: "asc" }], select: { id: true, batchNumber: true, expiresOn: true } },
        suppliers: { where: { isPreferred: true }, take: 1, select: { supplierId: true } },
        attributes: true,
      },
    }),
    listCategories(organizationId),
    listPolicies(organizationId),
    listStockLocations(organizationId),
    kind === "receive" ? listSuppliers(organizationId) : Promise.resolve([]),
    wantsRecipients
      ? prisma.employee.findMany({
          where: { organizationId, deletedAt: null, employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] }, ...staffOnlyEmployeeWhere() },
          orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
          select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true, departmentId: true },
        })
      : Promise.resolve([]),
    wantsRecipients ? prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    wantsRecipients
      ? prisma.asset.findMany({
          where: { organizationId, archivedAt: null },
          orderBy: { assetNumber: "asc" },
          take: 2000,
          select: {
            id: true,
            assetNumber: true,
            description: true,
            manufacturer: true,
            modelName: true,
            locationId: true,
            assetType: true,
            categoryDefinitionId: true,
            categoryDefinition: { select: { name: true } },
            responsibleDepartmentId: true,
            assignedEmployee: { select: { firstName: true, lastName: true, preferredName: true } },
          },
        })
      : Promise.resolve([]),
    wantsRecipients ? listLocationTree(organizationId) : Promise.resolve([]),
    kind === "issue" || (kind === "return" && within)
      ? prisma.inventoryCompatibility.findMany({ where: { organizationId, item: { status: "ACTIVE", ...(within ? { categoryId: { in: [...within] } } : {}) } }, select: { itemId: true, assetId: true, manufacturer: true, modelName: true } })
      : Promise.resolve([]),
    prisma.inventoryFieldDefinition.findMany({ where: { organizationId, isActive: true }, orderBy: { sortOrder: "asc" }, select: { key: true, label: true } }),
  ]);
  const colourKeys = [...new Set(fieldDefs.filter(isColourField).map((f) => f.key))];
  const catPath = new Map(categories.map((c) => [c.id, c.path]));
  return {
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      sku: i.sku,
      barcode: i.barcode,
      brand: i.brand,
      model: i.model,
      categoryPath: catPath.get(i.categoryId) ?? "",
      tracksBatches: i.tracksBatches,
      tracksExpiry: i.tracksExpiry,
      baseUnit: i.baseUnit,
      packs: i.units.map((u) => ({ unitId: u.unitId, name: u.unit.name, plural: u.unit.plural, factor: num0(u.factor), barcode: u.barcode })),
      stock: i.balances.map((b) => ({ locationId: b.locationId, batchId: b.batchId, onHand: num0(b.onHand), available: num0(b.onHand) - num0(b.reserved) })),
      batches: i.batches.map((b) => ({ id: b.id, batchNumber: b.batchNumber, expiresOn: b.expiresOn ? b.expiresOn.toISOString().slice(0, 10) : null })),
      levels: resolveLevels(policies, { id: i.id, categoryChain: categoryChain(i.categoryId, categories) })?.levels ?? null,
      preferredSupplierId: i.suppliers[0]?.supplierId ?? null,
      colour: colourOf(i.attributes, colourKeys),
    })),
    locations: stockLocations.filter((l) => l.holdsStock).map((l) => ({ id: l.locationId, path: l.path, isDefault: l.isDefault })),
    suppliers: suppliers.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name })),
    employees: employees.map((e) => ({ id: e.id, label: `${e.preferredName || e.firstName} ${e.lastName} (${e.employeeNumber})`, departmentId: e.departmentId })),
    departments: departments.map((d) => ({ id: d.id, label: d.name })),
    assets: assets.filter((a) => !seen || seen.has(a.id) || fitRules.some((r) => ruleFitsAsset(r, a))).map((a) => {
      const place = a.locationId && tree.some((l) => l.id === a.locationId) ? locationPathLabel(a.locationId, tree) : null;
      const holder = a.assignedEmployee ? `${a.assignedEmployee.preferredName?.trim() || a.assignedEmployee.firstName} ${a.assignedEmployee.lastName}` : null;
      return {
        id: a.id,
        label: [a.assetNumber, modelLabel(a.manufacturer, a.modelName) || a.description, holder ?? place].filter(Boolean).join(" · "),
        assetNumber: a.assetNumber,
        model: modelLabel(a.manufacturer, a.modelName) || a.description || null,
        holder,
        placeId: a.locationId,
        place,
        fits: kind === "return" ? [] : [...new Set(fitRules.filter((r) => ruleFitsAsset(r, a)).map((r) => r.itemId))],
        categoryId: a.categoryDefinitionId,
        categoryName: a.categoryDefinition?.name ?? null,
        assetType: a.assetType,
        manufacturer: a.manufacturer,
        departmentId: a.responsibleDepartmentId,
      };
    }),
    places: tree.map((l) => ({ id: l.id, label: locationPathLabel(l.id, tree) })).sort((a, b) => a.label.localeCompare(b.label)),
  };
}

async function userNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
}

// ─── History ────────────────────────────────────────────────────────────────

export type MovementFilters = { type?: string; q?: string; from?: string; to?: string; item?: string; asset?: string; department?: string };

const RECIPIENT_SELECT = {
  recipientType: true,
  recipientText: true,
  recipientEmployee: { select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true } },
  recipientDepartment: { select: { id: true, name: true } },
  recipientAsset: {
    select: { id: true, assetNumber: true, description: true, manufacturer: true, modelName: true, assetType: true, categoryDefinitionId: true, categoryDefinition: { select: { name: true } } },
  },
  recipientLocation: { select: { id: true, name: true } },
} satisfies Prisma.InventoryTransactionSelect;

type RecipientFields = Prisma.InventoryTransactionGetPayload<{ select: typeof RECIPIENT_SELECT }>;

/** Who or what it was for, with the department when an issue records one too. */
export function recipientLabel(t: RecipientFields): string | null {
  return issueTargetLabel(t);
}

/** Issues: the machine, its type and brand (read from the asset), and the department, each on its own. */
export function recipientParts(t: RecipientFields) {
  const a = t.recipientAsset;
  return {
    asset: a ? recordedAssetLabel(a) : "",
    equipmentType: a ? equipmentTypeOf({ categoryId: a.categoryDefinitionId, categoryName: a.categoryDefinition?.name ?? null, assetType: a.assetType }).label : "",
    brand: a?.manufacturer?.trim() ?? "",
    department: t.recipientDepartment?.name ?? "",
  };
}

function movementWhere(organizationId: string, f: MovementFilters, within: Within = null): Prisma.InventoryTransactionWhereInput {
  const where: Prisma.InventoryTransactionWhereInput = { organizationId, status: { in: ["POSTED", "REVERSED"] } };
  if (f.type && isTransactionType(f.type)) where.type = f.type;
  const range: Prisma.DateTimeFilter = {};
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) range.gte = new Date(`${f.from}T00:00:00-04:00`);
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) range.lt = new Date(new Date(`${f.to}T00:00:00-04:00`).getTime() + 24 * 3600 * 1000);
  if (range.gte || range.lt) where.occurredAt = range;
  if (f.item || within) where.lines = { some: { ...(f.item ? { itemId: f.item } : {}), ...lineWithin(within) } };
  if (f.asset) where.recipientAssetId = f.asset;
  // A department: issues recorded with it, and (as the reports count them) older
  // ones without a department whose person or machine belongs to it.
  if (f.department) {
    where.AND = [
      {
        OR: [
          { recipientDepartmentId: f.department },
          { recipientDepartmentId: null, recipientEmployee: { departmentId: f.department } },
          { recipientDepartmentId: null, recipientEmployeeId: null, recipientAsset: { responsibleDepartmentId: f.department } },
        ],
      },
    ];
  }
  const q = f.q?.trim();
  if (q) {
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { reference: { contains: q, mode: "insensitive" } },
      { recipientText: { contains: q, mode: "insensitive" } },
      { lines: { some: { AND: [lineWithin(within)], item: { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] } } } },
      { recipientEmployee: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }] } },
      { recipientDepartment: { name: { contains: q, mode: "insensitive" } } },
      { recipientLocation: { name: { contains: q, mode: "insensitive" } } },
      { recipientAsset: { OR: [{ assetNumber: { contains: q, mode: "insensitive" } }, { manufacturer: { contains: q, mode: "insensitive" } }, { modelName: { contains: q, mode: "insensitive" } }] } },
      { supplier: { name: { contains: q, mode: "insensitive" } } },
    ];
  }
  return where;
}

export type MovementListRow = {
  id: string;
  number: string;
  type: string;
  label: string;
  occurredAt: Date;
  summary: string;
  lineCount: number;
  where: string | null;
  party: string | null;
  by: string;
  reversed: boolean;
  isReversal: boolean;
};

/** Posted movements, newest first (one row per movement). */
export async function listMovements(organizationId: string, filters: MovementFilters, take = 200, within: Within = null): Promise<{ rows: MovementListRow[]; total: number }> {
  const where = movementWhere(organizationId, filters, within);
  const [rows, total, tree] = await Promise.all([
    prisma.inventoryTransaction.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { number: "desc" }],
      take,
      select: {
        id: true,
        number: true,
        type: true,
        status: true,
        occurredAt: true,
        reversesId: true,
        reversedBy: { select: { id: true } },
        supplier: { select: { name: true } },
        createdByUserId: true,
        ...RECIPIENT_SELECT,
        lines: {
          where: lineWithin(within),
          orderBy: { lineNo: "asc" },
          select: { quantity: true, fromLocationId: true, toLocationId: true, item: { select: { name: true, baseUnit: { select: { name: true, plural: true } } } } },
        },
      },
    }),
    prisma.inventoryTransaction.count({ where }),
    listLocationTree(organizationId),
  ]);
  const place = (id: string | null) => (id ? locationPathLabel(id, tree) : null);
  const names = await userNames(rows.map((t) => t.createdByUserId));
  return {
    total,
    rows: rows.map((t) => {
      const first = t.lines[0];
      const more = t.lines.length - 1;
      const summary = first ? `${first.item.name} × ${num0(first.quantity).toLocaleString("en-TT", { maximumFractionDigits: 3 })}${more > 0 ? `, and ${more} more` : ""}` : "";
      const from = place(first?.fromLocationId ?? null);
      const to = place(first?.toLocationId ?? null);
      return {
        id: t.id,
        number: t.number,
        type: t.type,
        label: t.reversesId ? "Reversal" : isTransactionType(t.type) ? TRANSACTION_LABELS[t.type] : t.type,
        occurredAt: t.occurredAt,
        summary,
        lineCount: t.lines.length,
        where: from && to ? `${from} → ${to}` : (to ?? from),
        party: t.supplier?.name ?? recipientLabel(t),
        by: names.get(t.createdByUserId) ?? "",
        reversed: Boolean(t.reversedBy),
        isReversal: Boolean(t.reversesId),
      };
    }),
  };
}

export const MOVEMENT_TYPE_FILTERS: { value: TransactionType; label: string }[] = TRANSACTION_TYPES.filter((t) => t !== "RESERVE" && t !== "RELEASE").map((t) => ({
  value: t,
  label: TRANSACTION_LABELS[t],
}));

/** One row per line, for the Excel download. */
export async function listMovementLines(organizationId: string, filters: MovementFilters, take = 20000) {
  const [rows, tree] = await Promise.all([
    prisma.inventoryTransactionLine.findMany({
      where: { transaction: movementWhere(organizationId, filters) },
      orderBy: [{ transaction: { occurredAt: "desc" } }, { transaction: { number: "desc" } }, { lineNo: "asc" }],
      take,
      select: {
        quantity: true,
        enteredQuantity: true,
        unitCost: true,
        fromLocationId: true,
        toLocationId: true,
        enteredUnit: { select: { name: true } },
        batch: { select: { batchNumber: true } },
        item: { select: { name: true, sku: true, baseUnit: { select: { name: true } } } },
        transaction: {
          select: {
            number: true,
            type: true,
            occurredAt: true,
            reversesId: true,
            reference: true,
            reason: true,
            supplier: { select: { name: true } },
            createdByUserId: true,
            ...RECIPIENT_SELECT,
          },
        },
      },
    }),
    listLocationTree(organizationId),
  ]);
  const place = (id: string | null) => (id ? locationPathLabel(id, tree) : "");
  const names = await userNames(rows.map((l) => l.transaction.createdByUserId));
  return rows.map((l) => {
    const t = l.transaction;
    const quantity = num0(l.quantity);
    const unitCost = num(l.unitCost);
    return {
      date: t.occurredAt,
      number: t.number,
      type: t.reversesId ? "Reversal" : isTransactionType(t.type) ? TRANSACTION_LABELS[t.type] : t.type,
      item: l.item.name,
      sku: l.item.sku,
      quantity,
      unit: l.item.baseUnit.name,
      entered: `${num0(l.enteredQuantity).toLocaleString("en-TT", { maximumFractionDigits: 3 })} ${l.enteredUnit?.name ?? ""}`.trim(),
      batch: l.batch?.batchNumber ?? "",
      from: place(l.fromLocationId),
      to: place(l.toLocationId),
      party: t.supplier?.name ?? recipientLabel(t) ?? "",
      ...recipientParts(t),
      reference: t.reference ?? "",
      reason: t.reason ?? "",
      unitCost,
      value: unitCost === null ? null : Math.round(unitCost * quantity * 100) / 100,
      by: names.get(t.createdByUserId) ?? "",
    };
  });
}

// ─── One movement ───────────────────────────────────────────────────────────

/** `visibleAssets` limits the equipment named beside it to what the viewer may see. */
export async function getMovement(organizationId: string, id: string, within: Within = null, visibleAssets: Prisma.AssetWhereInput = { id: { in: [] } }) {
  const [t, tree] = await Promise.all([
    prisma.inventoryTransaction.findFirst({
      where: { id, organizationId, status: { in: ["POSTED", "REVERSED"] }, ...(within ? { lines: { some: lineWithin(within) } } : {}) },
      select: {
        id: true,
        number: true,
        type: true,
        status: true,
        occurredAt: true,
        postedAt: true,
        reason: true,
        reference: true,
        notes: true,
        supplier: { select: { id: true, name: true, contactName: true, phone: true } },
        createdByUserId: true,
        reverses: { select: { id: true, number: true } },
        reversedBy: { select: { id: true, number: true } },
        handout: { select: { assignments: { where: { asset: { AND: [{ parentAssetId: null }, visibleAssets] } }, select: { asset: { select: { id: true, assetNumber: true, manufacturer: true, modelName: true } } } } } },
        ...RECIPIENT_SELECT,
        _count: { select: { lines: true } },
        lines: {
          where: lineWithin(within),
          orderBy: { lineNo: "asc" },
          select: {
            id: true,
            lineNo: true,
            quantity: true,
            enteredQuantity: true,
            unitCost: true,
            fromLocationId: true,
            toLocationId: true,
            enteredUnit: { select: { name: true, plural: true } },
            reason: true,
            batch: { select: { batchNumber: true, expiresOn: true } },
            item: { select: { id: true, name: true, sku: true, categoryId: true, baseUnit: { select: { name: true, plural: true } } } },
          },
        },
        documents: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, storedFileId: true, storedFile: { select: { fileName: true } } } },
      },
    }),
    listLocationTree(organizationId),
  ]);
  if (!t) return null;
  const names = await userNames([t.createdByUserId]);
  const place = (lid: string | null) => (lid ? locationPathLabel(lid, tree) : null);
  const lines = t.lines.map((l) => {
    const quantity = num0(l.quantity);
    const unitCost = num(l.unitCost);
    return {
      id: l.id,
      item: l.item,
      reason: l.reason,
      quantity,
      entered: num0(l.enteredQuantity),
      enteredUnit: l.enteredUnit,
      isPack: Boolean(l.enteredUnit && l.enteredUnit.name !== l.item.baseUnit.name),
      batch: l.batch ? { number: l.batch.batchNumber, expiresOn: l.batch.expiresOn } : null,
      from: place(l.fromLocationId),
      to: place(l.toLocationId),
      unitCost,
      value: unitCost === null ? null : Math.round(unitCost * quantity * 100) / 100,
    };
  });
  const type = isTransactionType(t.type) ? t.type : null;
  const totalValue = lines.every((l) => l.value === null) ? null : lines.reduce((n, l) => n + (l.value ?? 0), 0);
  return {
    ...t,
    typeLabel: t.reverses ? "Reversal" : type ? TRANSACTION_LABELS[type] : t.type,
    recipient: recipientLabel(t),
    /** For the detail page and receipt: what it was for, and the department on its own line. */
    target: issueTargetLabel({ ...t, recipientDepartment: null }),
    parts: recipientParts(t),
    /** Equipment that went out on the same ticket. */
    together: (t.handout?.assignments ?? []).map(({ asset }) => ({ id: asset.id, assetNumber: asset.assetNumber, label: modelLabel(asset.manufacturer, asset.modelName) })),
    by: names.get(t.createdByUserId) ?? null,
    /** Lines of stock this person does not look after. */
    hiddenLines: t._count.lines - lines.length,
    lines,
    from: lines[0]?.from ?? null,
    to: lines[0]?.to ?? null,
    totalValue,
  };
}

export type MovementDetail = NonNullable<Awaited<ReturnType<typeof getMovement>>>;

/** For the movements filter: departments, and the label of a machine the list is narrowed to. */
export async function getMovementFilterOptions(organizationId: string, assetId?: string, visibleAssets: Prisma.AssetWhereInput = {}) {
  const [departments, asset] = await Promise.all([
    prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    assetId ? prisma.asset.findFirst({ where: { AND: [{ id: assetId, organizationId }, visibleAssets] }, select: { assetNumber: true, description: true, manufacturer: true, modelName: true } }) : null,
  ]);
  return { departments, assetLabel: asset ? recordedAssetLabel(asset) : null };
}

/** Whether a person limited to some categories may open this movement's papers: every line is theirs. */
export async function movementIsWithin(organizationId: string, id: string, within: Within): Promise<boolean> {
  if (!within) return true;
  const [all, theirs] = await Promise.all([
    prisma.inventoryTransactionLine.count({ where: { transactionId: id, transaction: { organizationId } } }),
    prisma.inventoryTransactionLine.count({ where: { transactionId: id, transaction: { organizationId }, ...lineWithin(within) } }),
  ]);
  return all > 0 && all === theirs;
}
