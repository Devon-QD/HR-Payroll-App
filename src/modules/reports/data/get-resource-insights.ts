import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { listMaintenanceDue } from "@/src/modules/assets/data/get-maintenance";
import { getStockOverview } from "@/src/modules/assets/data/get-resource-overview";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { brandKeyOf, equipmentTypeOf } from "@/src/modules/inventory/lib/issue-chain";
import type { Prisma } from "@/generated/prisma/client";
import { countByMonth, lastMonths, sumByMonth, topWithOther, type MonthKey } from "@/src/modules/reports/lib/insights-math";
import { periodWindow, yearEarlier, type InsightPeriod } from "@/src/modules/reports/lib/insights-story";
import type { AssetFacts, LabelValue, ResourceFacts, StockFacts } from "@/src/modules/reports/lib/resource-insights-story";

/*
 * Assets and stock insights: the asset register, maintenance and the stock
 * ledger over a period, beside the same months a year earlier. Assets only
 * as far as the viewer's asset access reaches (the same scope as the asset
 * reports); stock only with inventory access, and stock values only with
 * inventory.cost.view.
 */

const OUT_OF_SERVICE = ["RETIRED", "LOST", "STOLEN"] as const;
const STATUS_LABEL: Record<string, string> = {
  ASSIGNED: "In use",
  AVAILABLE: "In store",
  IN_REPAIR: "In repair",
  AWAITING_CHECK: "Awaiting check",
};
const RECIPIENT_LABEL: Record<string, string> = {
  EMPLOYEE: "People",
  DEPARTMENT: "Departments",
  ASSET: "Assets",
  LOCATION: "Places",
  PROJECT: "Projects and events",
  OTHER: "Other",
};

const num = (v: { toString(): string } | null | undefined) => (v == null ? 0 : Number(v.toString()));
const cents = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const ranked = (map: Map<string, LabelValue>, limit: number, places = 0) =>
  topWithOther(
    [...map.values()].map((row) => ({ ...row, value: Math.round(row.value * 10 ** places) / 10 ** places })).filter((row) => row.value > 0),
    limit,
  );
function add(map: Map<string, LabelValue>, label: string, value: number, href?: string) {
  const row = map.get(label) ?? { label, value: 0, ...(href ? { href } : {}) };
  row.value += value;
  map.set(label, row);
}

type Window = { months: MonthKey[]; from: Date; to: Date; withNow: boolean };

function windowOf(end: Date, count: number, withNow: boolean): Window {
  const months = lastMonths(end, count);
  return {
    months,
    from: new Date(`${months[0]}-01T00:00:00.000Z`),
    to: new Date(`${iso(end)}T23:59:59.999Z`),
    withNow,
  };
}

async function assetFacts(organizationId: string, scope: Prisma.AssetWhereInput, w: Window): Promise<AssetFacts> {
  const inWindow = (d: Date | null) => d != null && d >= w.from && d <= w.to;
  const [assets, visits] = await Promise.all([
    prisma.asset.findMany({
      where: { AND: [{ organizationId }, scope] },
      select: {
        id: true,
        assetNumber: true,
        manufacturer: true,
        modelName: true,
        description: true,
        category: true,
        status: true,
        archivedAt: true,
        isHistoricalRecord: true,
        purchaseDate: true,
        receivedDate: true,
        createdAt: true,
        purchaseCost: true,
        purchaseCostCertainty: true,
        warrantyEndsOn: true,
        categoryDefinition: { select: { name: true } },
        responsibleDepartment: { select: { id: true, name: true } },
      },
    }),
    prisma.assetMaintenance.findMany({
      where: { organizationId, performedOn: { gte: w.from, lte: w.to }, asset: { AND: [scope] } },
      select: { assetId: true, performedOn: true, cost: true },
    }),
  ]);

  // When it arrived: received, else bought, else (new records only) when it was entered.
  const arrived = assets.map((a) => a.receivedDate ?? a.purchaseDate ?? (a.isHistoricalRecord ? null : a.createdAt));
  const bought = assets.filter((a) => inWindow(a.purchaseDate) && a.purchaseCostCertainty !== "CONFIRMED_ZERO" && num(a.purchaseCost) > 0);

  const costBy = new Map<string, number>();
  for (const a of bought) costBy.set(a.id, (costBy.get(a.id) ?? 0) + num(a.purchaseCost));
  for (const v of visits) costBy.set(v.assetId, (costBy.get(v.assetId) ?? 0) + num(v.cost));
  const byId = new Map(assets.map((a) => [a.id, a]));
  const topCost = [...costBy]
    .map(([id, value]) => {
      const a = byId.get(id);
      const name = a ? [a.manufacturer, a.modelName].filter(Boolean).join(" ") || a.description || "Asset" : "Asset";
      return { label: a ? `${a.assetNumber} · ${name}` : name, value: cents(value), href: `/assets/${id}` };
    })
    .filter((row) => row.value > 0)
    .sort((x, y) => y.value - x.value)
    .slice(0, 8);

  const inService = assets.filter((a) => a.archivedAt == null && !(OUT_OF_SERVICE as readonly string[]).includes(a.status));
  const byCategory = new Map<string, LabelValue>();
  const byDepartment = new Map<string, LabelValue>();
  const byStatus = new Map<string, LabelValue>();
  for (const a of inService) {
    add(byCategory, a.categoryDefinition?.name ?? labelAssetEnum(a.category), 1);
    add(byDepartment, a.responsibleDepartment?.name ?? "No department", 1);
    add(byStatus, STATUS_LABEL[a.status] ?? labelAssetEnum(a.status), 1);
  }

  let now: AssetFacts["now"] = { inService: 0, assigned: 0, available: 0, inRepair: 0, awaitingCheck: 0, warrantyEndingSoon: 0, maintenanceDue: 0, maintenanceOverdue: 0 };
  if (w.withNow) {
    const today = todayIsoDate();
    const soon = new Date(`${today}T00:00:00.000Z`);
    soon.setUTCDate(soon.getUTCDate() + 90);
    const due = await listMaintenanceDue(organizationId, scope, today);
    const status = (s: string) => inService.filter((a) => a.status === s).length;
    now = {
      inService: inService.length,
      assigned: status("ASSIGNED"),
      available: status("AVAILABLE"),
      inRepair: status("IN_REPAIR"),
      awaitingCheck: status("AWAITING_CHECK"),
      warrantyEndingSoon: inService.filter((a) => (iso(a.warrantyEndsOn) ?? "") >= today && a.warrantyEndsOn! <= soon).length,
      maintenanceDue: due.length,
      maintenanceOverdue: due.filter((m) => m.due.state === "overdue").length,
    };
  }

  return {
    now,
    addedByMonth: countByMonth(arrived.map((d) => (inWindow(d) ? iso(d) : null)), w.months),
    purchaseCostByMonth: sumByMonth(bought.map((a) => ({ date: a.purchaseDate!.toISOString(), value: num(a.purchaseCost) })), w.months).map(cents),
    maintenanceCostByMonth: sumByMonth(visits.map((v) => ({ date: v.performedOn.toISOString(), value: num(v.cost) })), w.months).map(cents),
    maintenanceJobsByMonth: countByMonth(visits.map((v) => iso(v.performedOn)), w.months),
    byCategory: ranked(byCategory, 8),
    byDepartment: ranked(byDepartment, 8),
    byStatus: [...byStatus.values()].sort((x, y) => y.value - x.value),
    topCost,
  };
}

async function stockFacts(organizationId: string, showCost: boolean, w: Window): Promise<StockFacts> {
  const standing = { organizationId, status: "POSTED", reversesId: null, reversedBy: { is: null }, occurredAt: { gte: w.from, lte: w.to } };
  const [issued, received, requests, overview] = await Promise.all([
    prisma.inventoryTransactionLine.findMany({
      where: { transaction: { ...standing, type: "ISSUE" } },
      select: {
        quantity: true,
        unitCost: true,
        item: { select: { id: true, name: true } },
        transaction: {
          select: {
            id: true,
            occurredAt: true,
            recipientType: true,
            recipientAssetId: true,
            recipientDepartment: { select: { name: true } },
            recipientEmployee: { select: { department: { select: { name: true } } } },
            recipientAsset: {
              select: { manufacturer: true, assetType: true, categoryDefinitionId: true, categoryDefinition: { select: { name: true } }, responsibleDepartment: { select: { name: true } } },
            },
          },
        },
      },
    }),
    showCost
      ? prisma.inventoryTransactionLine.findMany({
          where: { transaction: { ...standing, type: "RECEIPT" } },
          select: { quantity: true, unitCost: true, transaction: { select: { occurredAt: true } } },
        })
      : Promise.resolve([]),
    prisma.inventoryRequest.findMany({
      where: { organizationId, createdAt: { gte: w.from, lte: w.to } },
      select: { createdAt: true },
    }),
    w.withNow ? getStockOverview(organizationId) : Promise.resolve(null),
  ]);

  const issueDates = new Map<string, string>();
  const topItems = new Map<string, LabelValue>();
  const byRecipient = new Map<string, LabelValue>();
  const byDepartment = new Map<string, LabelValue>();
  const byEquipmentType = new Map<string, LabelValue>();
  const byBrand = new Map<string, LabelValue>();
  const brandSpelling = new Map<string, string>();
  for (const line of issued) {
    const t = line.transaction;
    issueDates.set(t.id, t.occurredAt.toISOString());
    // By value when costs show; otherwise by how many times each was given out (per line).
    const value = showCost ? num(line.quantity) * num(line.unitCost) : 1;
    add(topItems, line.item.name, value, `/assets/inventory?item=${line.item.id}`);
    const kind = t.recipientAssetId ? "ASSET" : (t.recipientType ?? "OTHER");
    add(byRecipient, RECIPIENT_LABEL[kind] ?? "Other", value);
    const dept = t.recipientDepartment?.name ?? t.recipientEmployee?.department?.name ?? t.recipientAsset?.responsibleDepartment?.name ?? "No department";
    add(byDepartment, dept, value);
    const asset = t.recipientAsset;
    if (asset) {
      add(byEquipmentType, equipmentTypeOf({ categoryId: asset.categoryDefinitionId, categoryName: asset.categoryDefinition?.name ?? null, assetType: asset.assetType }).label, value);
      const key = brandKeyOf(asset.manufacturer);
      if (key && !brandSpelling.has(key)) brandSpelling.set(key, asset.manufacturer!.trim());
      add(byBrand, key ? brandSpelling.get(key)! : "No brand recorded", value);
    }
  }
  const places = showCost ? 2 : 0;
  return {
    now: overview ? { items: overview.figures.items, needRestock: overview.figures.restock, out: overview.figures.out } : { items: 0, needRestock: 0, out: 0 },
    issuesByMonth: countByMonth([...issueDates.values()].map((d) => d.slice(0, 10)), w.months),
    issuedValueByMonth: showCost
      ? sumByMonth(issued.map((l) => ({ date: l.transaction.occurredAt.toISOString(), value: num(l.quantity) * num(l.unitCost) })), w.months).map(cents)
      : null,
    receivedValueByMonth: showCost
      ? sumByMonth(received.map((l) => ({ date: l.transaction.occurredAt.toISOString(), value: num(l.quantity) * num(l.unitCost) })), w.months).map(cents)
      : null,
    requestsByMonth: countByMonth(requests.map((r) => iso(r.createdAt)), w.months),
    topItems: ranked(topItems, 8, places),
    byRecipient: [...byRecipient.values()].map((r) => ({ ...r, value: Math.round(r.value * 10 ** places) / 10 ** places })).filter((r) => r.value > 0).sort((x, y) => y.value - x.value),
    byDepartment: ranked(byDepartment, 8, places),
    byEquipmentType: ranked(byEquipmentType, 8, places),
    byBrand: ranked(byBrand, 8, places),
  };
}

/** Whether this viewer may open Assets and stock insights (asset reports or stock). */
export async function canSeeResourceInsights(): Promise<boolean> {
  const [assetAccess, inventory] = await Promise.all([getAssetAccess(), getInventoryAccess()]);
  return Boolean(assetAccess?.can("report") || inventory);
}

export type ResourceInsightsView = {
  period: InsightPeriod;
  current: ResourceFacts;
  /** The same period a year earlier, for comparisons. */
  previous: ResourceFacts;
  /** Stock figures are values at cost (else counts). */
  stockCost: boolean;
};

/**
 * The chosen period and the same period a year earlier, as far as this
 * viewer's asset and stock access reaches. Null when they may see neither.
 */
export async function getResourceInsightsForViewer(period: InsightPeriod = "12m"): Promise<ResourceInsightsView | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const [assetAccess, inventory] = await Promise.all([getAssetAccess(), getInventoryAccess()]);
  const assetScope = assetAccess?.can("report") ? assetAccess.where("report") : null;
  const stock = inventory && inventory.organizationId === organizationId ? inventory : null;
  if (!assetScope && !stock) return null;
  const stockCost = Boolean(stock?.can("inventory.cost.view"));

  const { end, months } = periodWindow(period, todayIsoDate());
  const load = async (w: Window): Promise<ResourceFacts> => {
    const [assets, stockFigures] = await Promise.all([
      assetScope ? assetFacts(organizationId, assetScope, w) : Promise.resolve(null),
      stock ? stockFacts(organizationId, stockCost, w) : Promise.resolve(null),
    ]);
    return { months: w.months, assets, stock: stockFigures };
  };
  const [current, previous] = await Promise.all([
    load(windowOf(end, months, true)),
    load(windowOf(yearEarlier(end), months, false)),
  ]);
  return { period, current, previous, stockCost };
}
