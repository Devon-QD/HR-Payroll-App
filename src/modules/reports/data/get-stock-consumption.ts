import "server-only";

import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { spendingRange, type SpendingPeriod } from "@/src/modules/reports/lib/resource-spending";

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

export type ConsumptionBy = "item" | "recipient";
export const parseConsumptionBy = (v: string | null | undefined): ConsumptionBy => (v === "recipient" ? "recipient" : "item");

export type ConsumptionRow = { key: string; label: string; detail: string | null; quantity: number | null; unit: string | null; issues: number; value: number | null };

export type StockConsumptionReport = {
  period: SpendingPeriod;
  range: { from: string | null; to: string | null };
  by: ConsumptionBy;
  showsCost: boolean;
  rows: ConsumptionRow[];
  totals: { issues: number; value: number | null };
};

/** Stock given out in a period (issues that stand), by item or by who or what received it. */
export async function getStockConsumptionReport(period: SpendingPeriod, by: ConsumptionBy): Promise<StockConsumptionReport> {
  const access = await getInventoryAccess();
  if (!access) redirect("/reports");
  const range = spendingRange(period, todayIsoDate());
  const showsCost = access.can("inventory.cost.view");
  // Who holds a machine is asset information: only for people who may see every asset.
  const showWhere = Boolean((await getAssetAccess())?.canEverywhere("view"));
  const lines = await prisma.inventoryTransactionLine.findMany({
    where: {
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
      item: { select: { id: true, name: true, sku: true, baseUnit: { select: { name: true, plural: true } } } },
      transaction: {
        select: {
          recipientType: true,
          recipientText: true,
          recipientEmployee: { select: { id: true, firstName: true, lastName: true, preferredName: true } },
          recipientDepartment: { select: { id: true, name: true } },
          recipientLocation: { select: { id: true, name: true } },
          recipientAsset: {
            select: {
              id: true,
              assetNumber: true,
              manufacturer: true,
              modelName: true,
              location: { select: { name: true } },
              assignments: { where: { returnedAt: null }, take: 1, select: { employee: { select: { firstName: true, lastName: true, preferredName: true } }, location: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });

  const groups = new Map<string, ConsumptionRow & { tx: Set<string>; units: Set<string> }>();
  for (const l of lines) {
    const t = l.transaction;
    const [key, label, detail] =
      by === "item"
        ? [l.item.id, l.item.name, l.item.sku]
        : t.recipientEmployee
          ? [`e:${t.recipientEmployee.id}`, who(t.recipientEmployee), "Person"]
          : t.recipientDepartment
            ? [`d:${t.recipientDepartment.id}`, t.recipientDepartment.name, "Department"]
            : t.recipientAsset
              ? [`a:${t.recipientAsset.id}`, t.recipientAsset.assetNumber, assetDetail(showWhere, t.recipientAsset)]
              : t.recipientLocation
                ? [`l:${t.recipientLocation.id}`, t.recipientLocation.name, "Place"]
                : [`t:${t.recipientText ?? ""}`, t.recipientText ?? "Not recorded", t.recipientType === "PROJECT" ? "Project or event" : "Other"];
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
  rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.issues - a.issues || a.label.localeCompare(b.label));
  return {
    period,
    range,
    by,
    showsCost,
    rows,
    totals: { issues: new Set(lines.map((l) => l.transactionId)).size, value: showsCost ? cents(rows.reduce((n, r) => n + (r.value ?? 0), 0)) : null },
  };
}
