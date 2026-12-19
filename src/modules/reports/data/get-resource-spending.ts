import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { inRange, spendingRange, spendingTotal, type SpendingPeriod } from "@/src/modules/reports/lib/resource-spending";

const num = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? 0 : Number(v.toString()));
const cents = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const endOf = (s: string) => new Date(`${s}T23:59:59.999Z`);

export type SpendingRow = {
  id: string;
  assetNumber: string;
  label: string;
  department: string | null;
  acquisition: number;
  maintenance: number;
  /** Null when the viewer cannot see stock costs. */
  consumables: number | null;
  total: number;
};

export type ResourceSpendingReport = {
  period: SpendingPeriod;
  range: { from: string | null; to: string | null };
  currency: string;
  showsStockCost: boolean;
  rows: SpendingRow[];
  totals: { acquisition: number; maintenance: number; consumables: number | null; total: number };
  /** Stock given to people, departments, places and projects (not to an asset), at cost. */
  otherStock: { label: string; value: number }[] | null;
};

const RECIPIENT_LABELS: Record<string, string> = { EMPLOYEE: "To people", DEPARTMENT: "To departments", LOCATION: "To places", PROJECT: "To projects and events", OTHER: "Other" };

export async function getResourceSpendingReport(period: SpendingPeriod): Promise<ResourceSpendingReport> {
  const range = spendingRange(period, todayIsoDate());
  const empty: ResourceSpendingReport = { period, range, currency: "TTD", showsStockCost: false, rows: [], totals: { acquisition: 0, maintenance: 0, consumables: null, total: 0 }, otherStock: null };
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return empty;
  const [scope, inv] = await Promise.all([assetWhereFor("report"), getInventoryAccess()]);
  const showsStockCost = Boolean(inv && inv.organizationId === organizationId && inv.can("inventory.cost.view"));
  const dated = range.from && range.to ? { gte: day(range.from), lte: endOf(range.to) } : undefined;

  const assets = await prisma.asset.findMany({
    where: { AND: [{ organizationId }, scope] },
    select: {
      id: true,
      assetNumber: true,
      manufacturer: true,
      modelName: true,
      description: true,
      purchaseCost: true,
      purchaseCostCertainty: true,
      purchaseDate: true,
      currencyCode: true,
      responsibleDepartment: { select: { name: true } },
    },
  });
  const ids = assets.map((a) => a.id);
  const [maintenance, issued, other] = await Promise.all([
    prisma.assetMaintenance.groupBy({ by: ["assetId"], where: { organizationId, assetId: { in: ids }, ...(dated ? { performedOn: dated } : {}) }, _sum: { cost: true } }),
    showsStockCost
      ? prisma.inventoryTransactionLine.findMany({
          where: { transaction: { organizationId, type: "ISSUE", status: "POSTED", reversesId: null, reversedBy: { is: null }, recipientAssetId: { in: ids }, ...(dated ? { occurredAt: dated } : {}) } },
          select: { quantity: true, unitCost: true, transaction: { select: { recipientAssetId: true } } },
        })
      : Promise.resolve([]),
    showsStockCost
      ? prisma.inventoryTransactionLine.findMany({
          where: { transaction: { organizationId, type: "ISSUE", status: "POSTED", reversesId: null, reversedBy: { is: null }, recipientAssetId: null, ...(dated ? { occurredAt: dated } : {}) } },
          select: { quantity: true, unitCost: true, transaction: { select: { recipientType: true } } },
        })
      : Promise.resolve([]),
  ]);
  const maintenanceBy = new Map(maintenance.map((m) => [m.assetId, num(m._sum.cost)]));
  const consumablesBy = new Map<string, number>();
  for (const l of issued) {
    const id = l.transaction.recipientAssetId!;
    consumablesBy.set(id, (consumablesBy.get(id) ?? 0) + num(l.quantity) * num(l.unitCost));
  }

  const rows: SpendingRow[] = [];
  for (const a of assets) {
    const bought = a.purchaseCostCertainty === "CONFIRMED_ZERO" ? 0 : num(a.purchaseCost);
    const acquisition = period === "all" || inRange(iso(a.purchaseDate), range) ? bought : 0;
    const parts = { acquisition: cents(acquisition), maintenance: cents(maintenanceBy.get(a.id) ?? 0), consumables: showsStockCost ? cents(consumablesBy.get(a.id) ?? 0) : null };
    const total = spendingTotal(parts);
    if (total === 0) continue;
    rows.push({
      id: a.id,
      assetNumber: a.assetNumber,
      label: [a.manufacturer, a.modelName].filter(Boolean).join(" ") || a.description || "Asset",
      department: a.responsibleDepartment?.name ?? null,
      ...parts,
      total,
    });
  }
  rows.sort((x, y) => y.total - x.total || x.assetNumber.localeCompare(y.assetNumber));

  const sum = (pick: (r: SpendingRow) => number) => cents(rows.reduce((n, r) => n + pick(r), 0));
  const otherBy = new Map<string, number>();
  for (const l of other) {
    const label = RECIPIENT_LABELS[l.transaction.recipientType ?? "OTHER"] ?? "Other";
    otherBy.set(label, (otherBy.get(label) ?? 0) + num(l.quantity) * num(l.unitCost));
  }

  return {
    period,
    range,
    currency: assets[0]?.currencyCode ?? "TTD",
    showsStockCost,
    rows,
    totals: { acquisition: sum((r) => r.acquisition), maintenance: sum((r) => r.maintenance), consumables: showsStockCost ? sum((r) => r.consumables ?? 0) : null, total: sum((r) => r.total) },
    otherStock: showsStockCost ? [...otherBy.entries()].map(([label, value]) => ({ label, value: cents(value) })).filter((o) => o.value > 0) : null,
  };
}
