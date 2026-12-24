import "server-only";

import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { colourOf, isColourField } from "@/src/modules/inventory/lib/issue-chain";
import { spendingRange, type SpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { consumptionGroup, type ConsumptionBy } from "@/src/modules/reports/lib/stock-consumption";
import { consumptionDetail, type ConsumptionDetail } from "@/src/modules/reports/lib/stock-consumption-detail";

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

export { parseConsumptionBy, type ConsumptionBy } from "@/src/modules/reports/lib/stock-consumption";

export type ConsumptionRow = { key: string; label: string; detail: string | null; quantity: number | null; unit: string | null; issues: number; value: number | null };

export type StockConsumptionReport = {
  period: SpendingPeriod;
  range: { from: string | null; to: string | null };
  by: ConsumptionBy;
  showsCost: boolean;
  /** The consumable kind shown (an inventory category), or null for all. */
  category: { id: string; name: string } | null;
  categories: { id: string; name: string }[];
  detail: ConsumptionDetail;
  rows: ConsumptionRow[];
  totals: { issues: number; value: number | null };
};

/** Stock given out in a period (issues that stand), by item or by who or what received it. */
export async function getStockConsumptionReport(period: SpendingPeriod, by: ConsumptionBy, categoryId?: string | null): Promise<StockConsumptionReport> {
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
  const [lines, fieldDefs] = await Promise.all([
    prisma.inventoryTransactionLine.findMany({
    where: {
      ...(category ? { item: { categoryId: { in: [...inKind] } } } : {}),
      transaction: {
        organizationId: access.organizationId,
        type: "ISSUE",
        status: "POSTED",
        reversesId: null,
        reversedBy: { is: null },
        ...(range.from && range.to ? { occurredAt: { gte: new Date(`${range.from}T00:00:00.000Z`), lte: new Date(`${range.to}T23:59:59.999Z`) } } : {}),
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

  const groups = new Map<string, ConsumptionRow & { tx: Set<string>; units: Set<string> }>();
  for (const l of lines) {
    const t = l.transaction;
    const [key, label, detail] = consumptionGroup(by, { ...t, item: l.item, colour: colourOf(l.item.attributes, colourKeys) }, (a) => assetDetail(showWhere, a));
    const g = groups.get(key) ?? { key, label, detail, quantity: 0, unit: null, issues: 0, value: 0, tx: new Set<string>(), units: new Set<string>() };
    g.quantity = (g.quantity ?? 0) + num(l.quantity);
    g.value = (g.value ?? 0) + num(l.quantity) * num(l.unitCost);
    g.tx.add(l.transactionId);
    g.units.add(l.item.baseUnit.plural ?? l.item.baseUnit.name);
    groups.set(key, g);
  }
  const rows: ConsumptionRow[] = [...groups.values()].map(({ tx, units, ...g }) => ({
    ...g,
    // Quantities only add up within one item (one unit).
    quantity: by === "item" ? Math.round((g.quantity ?? 0) * 1000) / 1000 : null,
    unit: by === "item" ? ([...units][0] ?? null) : null,
    issues: tx.size,
    value: showsCost ? cents(g.value ?? 0) : null,
  }));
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
        date: t.occurredAt.toISOString().slice(0, 10),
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
  rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.issues - a.issues || a.label.localeCompare(b.label));
  return {
    period,
    range,
    by,
    showsCost,
    category: category ? { id: category.id, name: category.name } : null,
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    detail,
    rows,
    totals: { issues: new Set(lines.map((l) => l.transactionId)).size, value: showsCost ? cents(rows.reduce((n, r) => n + (r.value ?? 0), 0)) : null },
  };
}
