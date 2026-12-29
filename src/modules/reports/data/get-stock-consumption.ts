import "server-only";

import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { isoDateInTimeZone, todayIsoDate } from "@/src/lib/today";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { colourOf, isColourField } from "@/src/modules/inventory/lib/issue-chain";
import { spendingRange, type SpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { consumptionGroup, type ConsumptionBy, type ConsumptionOnly, type ConsumptionSort } from "@/src/modules/reports/lib/stock-consumption";
import { consumptionDetail, everyDaysOf, type ConsumptionDetail } from "@/src/modules/reports/lib/stock-consumption-detail";

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? 0 : Number(v.toString()));
const cents = (n: number) => Math.round(n * 100) / 100;
const who = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();

/** "HP LaserJet Pro 4301 · with Ann Lee" or "· at Finance, 2nd floor": where the machine is now. */
function assetDetail(showWhere: boolean, a: {
  manufacturer: string | null;
  modelName: string | null;
  location: { name: string } | null;
  assignments: { employee: { firstName: string; lastName: string; preferredName: string | null } | null; location: { name: string } | null }[];
}): string {
  const open = showWhere ? a.assignments[0] : undefined;
  const where = !showWhere ? null : open?.employee ? `with ${who(open.employee)}` : open?.location ? `at ${open.location.name}` : a.location ? `at ${a.location.name}` : null;
  return ["Asset", [a.manufacturer, a.modelName].filter(Boolean).join(" ") || null, where].filter(Boolean).join(" · ");
}

export { parseConsumptionBy, parseConsumptionOnly, parseConsumptionSort, type ConsumptionBy } from "@/src/modules/reports/lib/stock-consumption";

export type ConsumptionRow = { key: string; label: string; detail: string | null; quantity: number | null; unit: string | null; issues: number; everyDays: number | null; value: number | null };

export type StockConsumptionReport = {
  period: SpendingPeriod;
  range: { from: string | null; to: string | null };
  by: ConsumptionBy;
  showsCost: boolean;
  /** The consumable kind shown (an inventory category), or null for all. */
  category: { id: string; name: string } | null;
  categories: { id: string; name: string }[];
  sort: ConsumptionSort;
  /** One person, machine, department or item opened up, with its own page when the viewer may open it. */
  only: (ConsumptionOnly & { label: string; href: string | null }) | null;
  /** Equipment given out in the same period; null when the viewer does not see every asset. */
  equipment: EquipmentRow[] | null;
  detail: ConsumptionDetail;
  rows: ConsumptionRow[];
  totals: { issues: number; value: number | null };
};

export type EquipmentRow = { key: string; label: string; given: number; replaced: number; everyDays: number | null };

/** Equipment given to people in the period, by their department. "Replaced" had one of the same kind before and gave it back. */
async function equipmentByDepartment(organizationId: string, range: { from: string | null; to: string | null }, rateDays: number): Promise<EquipmentRow[]> {
  const given = await prisma.assetAssignment.findMany({
    where: {
      organizationId,
      employeeId: { not: null },
      asset: { parentAssetId: null },
      // A ticket undone at the counter was not given out.
      OR: [{ handoutId: null }, { handout: { is: { undoneAt: null } } }],
      ...(range.from && range.to ? { assignedAt: { gte: new Date(`${range.from}T00:00:00.000Z`), lte: new Date(`${range.to}T23:59:59.999Z`) } } : {}),
    },
    select: {
      assetId: true,
      employeeId: true,
      assignedAt: true,
      asset: { select: { assetType: true, responsibleDepartment: { select: { id: true, name: true } } } },
      employee: { select: { department: { select: { id: true, name: true } } } },
    },
  });
  const people = [...new Set(given.map((g) => g.employeeId!))];
  const before = people.length
    ? await prisma.assetAssignment.findMany({
        where: { organizationId, employeeId: { in: people }, returnedAt: { not: null }, OR: [{ handoutId: null }, { handout: { is: { undoneAt: null } } }] },
        select: { assetId: true, employeeId: true, assignedAt: true, asset: { select: { assetType: true } } },
      })
    : [];
  const rows = new Map<string, EquipmentRow>();
  for (const g of given) {
    const d = g.employee?.department ?? g.asset.responsibleDepartment ?? { id: "-", name: "No department" };
    const row = rows.get(d.id) ?? { key: d.id, label: d.name, given: 0, replaced: 0, everyDays: null };
    row.given += 1;
    if (before.some((b) => b.employeeId === g.employeeId && b.assetId !== g.assetId && b.asset.assetType === g.asset.assetType && b.assignedAt <= g.assignedAt)) row.replaced += 1;
    rows.set(d.id, row);
  }
  return [...rows.values()].map((row) => ({ ...row, everyDays: everyDaysOf(rateDays, row.given) })).sort((a, b) => b.given - a.given || a.label.localeCompare(b.label));
}

/** Stock given out in a period (issues that stand), by item or by who or what received it. */
export async function getStockConsumptionReport(
  period: SpendingPeriod,
  by: ConsumptionBy,
  categoryId?: string | null,
  { sort: asked = null, only = null }: { sort?: ConsumptionSort | null; only?: ConsumptionOnly | null } = {},
): Promise<StockConsumptionReport> {
  const access = await getInventoryAccess();
  if (!access) redirect("/reports");
  const today = todayIsoDate();
  const range = spendingRange(period, today);
  const categories = await prisma.inventoryCategory.findMany({
    where: { organizationId: access.organizationId, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, parentId: true },
  });
  const category = categories.find((c) => c.id === categoryId) ?? null;
  // A kind takes in the kinds inside it.
  const inKind = new Set<string>();
  if (category) {
    const walk = (id: string) => {
      inKind.add(id);
      for (const c of categories) if (c.parentId === id && !inKind.has(c.id)) walk(c.id);
    };
    walk(category.id);
  }
  const showsCost = access.can("inventory.cost.view");
  // Who holds a machine is asset information: only for people who may see every asset.
  const showWhere = Boolean((await getAssetAccess())?.canEverywhere("view"));
  // Without costs, "most costly" would give away the order of what is hidden.
  const sort: ConsumptionSort = showsCost ? (asked ?? "cost") : "often";
  const [found, fieldDefs] = await Promise.all([
    prisma.inventoryTransactionLine.findMany({
    where: {
      ...(category ? { item: { categoryId: { in: [...inKind] } } } : {}),
      transaction: {
        organizationId: access.organizationId,
        type: "ISSUE",
        status: "POSTED",
        reversesId: null,
        reversedBy: { is: null },
        ...(range.from && range.to ? { occurredAt: { gte: new Date(`${range.from}T00:00:00-04:00`), lte: new Date(`${range.to}T23:59:59.999-04:00`) } } : {}),
      },
    },
    select: {
      quantity: true,
      unitCost: true,
      transactionId: true,
      item: { select: { id: true, name: true, sku: true, attributes: true, baseUnit: { select: { name: true, plural: true } } } },
      transaction: {
        select: {
          occurredAt: true,
          recipientType: true,
          recipientText: true,
          recipientEmployee: { select: { id: true, firstName: true, lastName: true, preferredName: true, department: { select: { id: true, name: true } } } },
          recipientDepartment: { select: { id: true, name: true } },
          recipientLocation: { select: { id: true, name: true } },
          recipientAsset: {
            select: {
              id: true,
              assetNumber: true,
              manufacturer: true,
              modelName: true,
              assetType: true,
              categoryDefinitionId: true,
              categoryDefinition: { select: { name: true } },
              responsibleDepartment: { select: { id: true, name: true } },
              location: { select: { name: true } },
              assignments: { where: { returnedAt: null }, take: 1, select: { employee: { select: { firstName: true, lastName: true, preferredName: true } }, location: { select: { name: true } } } },
            },
          },
        },
      },
    },
  }),
    prisma.inventoryFieldDefinition.findMany({ where: { organizationId: access.organizationId, isActive: true }, select: { key: true, label: true } }),
  ]);
  const colourKeys = [...new Set(fieldDefs.filter(isColourField).map((f) => f.key))];

  const groupOf = (as: ConsumptionBy, l: (typeof found)[number]) =>
    consumptionGroup(as, { ...l.transaction, item: l.item, colour: colourOf(l.item.attributes, colourKeys) }, (a) => assetDetail(showWhere, a));
  const lines = only ? found.filter((l) => groupOf(only.by, l)[0] === only.key) : found;

  const groups = new Map<string, Omit<ConsumptionRow, "everyDays"> & { tx: Set<string>; units: Set<string> }>();
  for (const l of lines) {
    const [key, label, detail] = groupOf(by, l);
    const g = groups.get(key) ?? { key, label, detail, quantity: 0, unit: null, issues: 0, value: 0, tx: new Set<string>(), units: new Set<string>() };
    g.quantity = (g.quantity ?? 0) + num(l.quantity);
    g.value = (g.value ?? 0) + num(l.quantity) * num(l.unitCost);
    g.tx.add(l.transactionId);
    g.units.add(l.item.baseUnit.plural ?? l.item.baseUnit.name);
    groups.set(key, g);
  }
  const itemIds = [...new Set(lines.map((l) => l.item.id))];
  const balances = itemIds.length
    ? await prisma.inventoryBalance.groupBy({ by: ["itemId"], where: { organizationId: access.organizationId, itemId: { in: itemIds } }, _sum: { onHand: true } })
    : [];
  const onHand = new Map(balances.map((b) => [b.itemId, num(b._sum.onHand)]));
  const detail = consumptionDetail(
    lines.map((l) => {
      const t = l.transaction;
      const a = t.recipientAsset;
      const d = t.recipientDepartment ?? t.recipientEmployee?.department ?? a?.responsibleDepartment ?? null;
      return {
        date: isoDateInTimeZone(t.occurredAt),
        transactionId: l.transactionId,
        quantity: num(l.quantity),
        item: { id: l.item.id, name: l.item.name, unit: (l.item.baseUnit.plural ?? l.item.baseUnit.name).toLowerCase() },
        colour: colourOf(l.item.attributes, colourKeys),
        department: d ? { key: d.id, label: d.name } : null,
        person: t.recipientEmployee ? { key: t.recipientEmployee.id, label: who(t.recipientEmployee) } : null,
        machine: a ? { key: a.id, label: [a.assetNumber, [a.manufacturer, a.modelName].filter(Boolean).join(" ")].filter(Boolean).join(" · ") } : null,
      };
    }),
    range,
    today,
    onHand,
  );
  const rows: ConsumptionRow[] = [...groups.values()].map(({ tx, units, ...g }) => ({
    ...g,
    // Quantities only add up within one item (one unit).
    quantity: by === "item" ? Math.round((g.quantity ?? 0) * 1000) / 1000 : null,
    unit: by === "item" ? ([...units][0] ?? null) : null,
    issues: tx.size,
    everyDays: everyDaysOf(detail.rateDays, tx.size),
    value: showsCost ? cents(g.value ?? 0) : null,
  }));
  const cost = (r: ConsumptionRow) => r.value ?? 0;
  rows.sort((a, b) => (sort === "cost" ? cost(b) - cost(a) || b.issues - a.issues : b.issues - a.issues || cost(b) - cost(a)) || a.label.localeCompare(b.label));
  return {
    period,
    range,
    by,
    showsCost,
    category: category ? { id: category.id, name: category.name } : null,
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    sort,
    only: only ? { ...only, label: lines[0] ? groupOf(only.by, lines[0])[1] : "your choice", href: ownPage(only, showWhere) } : null,
    equipment: showWhere && !only && !category ? await equipmentByDepartment(access.organizationId, range, detail.rateDays) : null,
    detail,
    rows,
    totals: { issues: new Set(lines.map((l) => l.transactionId)).size, value: showsCost ? cents(rows.reduce((n, r) => n + (r.value ?? 0), 0)) : null },
  };
}

/** The person's, machine's or item's own page. */
function ownPage(only: ConsumptionOnly, seesAssets: boolean): string | null {
  if (only.by === "item") return `/assets/inventory/items/${only.key}`;
  if (!seesAssets) return null;
  if (only.by === "asset") return only.key === "-" ? null : `/assets/${only.key}`;
  if (only.by !== "recipient") return null;
  if (only.key.startsWith("a:")) return `/assets/${only.key.slice(2)}`;
  return only.key.startsWith("e:") ? `/assets/holders/${only.key.slice(2)}` : null;
}
