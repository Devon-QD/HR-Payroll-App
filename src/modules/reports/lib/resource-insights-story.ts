/**
 * Assets and stock insights: the key figures with their year-earlier
 * comparison and the few sentences that say what stands out. Pure and
 * client-safe, so the page, the print view and the Excel file all read the
 * same numbers the same way. Same shapes as People and payroll insights
 * (KeyFigure, Headline), so the same tiles and scorecard show them.
 */

import type { MonthKey } from "@/src/modules/reports/lib/insights-math";
import { figureChange, formatFigure, type Headline, type KeyFigure } from "@/src/modules/reports/lib/insights-story";

export type LabelValue = { label: string; value: number; href?: string };

/** What the asset figures are worked out from; null when the viewer can't see assets. */
export type AssetFacts = {
  /** Today's register, whatever period is shown (no history of status is kept). */
  now: {
    inService: number;
    assigned: number;
    available: number;
    inRepair: number;
    awaitingCheck: number;
    warrantyEndingSoon: number;
    maintenanceDue: number;
    maintenanceOverdue: number;
  };
  addedByMonth: number[];
  purchaseCostByMonth: number[];
  maintenanceCostByMonth: number[];
  maintenanceJobsByMonth: number[];
  byCategory: LabelValue[];
  byDepartment: LabelValue[];
  byStatus: LabelValue[];
  /** Assets that cost the most in the period (purchase + maintenance). */
  topCost: LabelValue[];
};

/** What the stock figures are worked out from; null when the viewer can't see stock. */
export type StockFacts = {
  now: { items: number; needRestock: number; out: number };
  /** Issues that stand (not reversed), counted per month. */
  issuesByMonth: number[];
  /** Value given out at cost; null when the viewer can't see stock costs. */
  issuedValueByMonth: number[] | null;
  receivedValueByMonth: number[] | null;
  requestsByMonth: number[];
  /** Top items given out: by value when costs are visible, else by how often. */
  topItems: LabelValue[];
  /** Given out to people, departments, assets, places, projects. */
  byRecipient: LabelValue[];
  /** Given out by the receiving department (a person's department, or the department itself). */
  byDepartment: LabelValue[];
  /** Given out to machines, by equipment type (the asset's category, else its built-in type). */
  byEquipmentType: LabelValue[];
  /** Given out to machines, by brand. */
  byBrand: LabelValue[];
};

export type ResourceFacts = {
  months: MonthKey[];
  assets: AssetFacts | null;
  stock: StockFacts | null;
};

const sum = (values: readonly number[] | null | undefined) => (values ?? []).reduce((total, value) => total + value, 0);
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
const plus = (a: readonly number[], b: readonly number[]) => a.map((value, index) => round(value + (b[index] ?? 0), 2));

/** Assets in use: assigned ÷ in service, as a percentage. */
export function utilisation(assets: AssetFacts | null): number | null {
  if (!assets || assets.now.inService === 0) return null;
  return round((assets.now.assigned / assets.now.inService) * 100, 1);
}

/** Purchases and maintenance per month, together. */
export function assetSpendByMonth(assets: AssetFacts): number[] {
  return plus(assets.purchaseCostByMonth, assets.maintenanceCostByMonth);
}

/**
 * Every key figure, with the same period a year earlier beside it where a
 * past figure exists. Figures without a monthly trend are about today only
 * (no history of status or stock level is kept), so they have no comparison.
 */
export function resourceKeyFigures(current: ResourceFacts, previous: ResourceFacts | null): KeyFigure[] {
  const figures: KeyFigure[] = [];
  const figure = (
    id: string,
    label: string,
    value: number | null,
    before: number | null,
    format: KeyFigure["format"],
    better: KeyFigure["better"],
    definition: string,
    trend?: number[],
  ) => figures.push({ id, label, value, previous: before, format, better, definition, trend, ...(trend ? {} : { today: true }) });

  const a = current.assets;
  const pa = previous?.assets ?? null;
  if (a) {
    figure("assets-in-service", "Assets in service", a.now.inService, null, "count", null, "Assets on the register today that are not retired, lost or stolen.");
    figure("assets-in-use", "Assets in use", utilisation(a), null, "percent", "up", "Assets assigned to a person or a place ÷ assets in service, today.");
    figure("assets-added", "Assets added", sum(a.addedByMonth), pa ? sum(pa.addedByMonth) : null, "count", null, "Assets received (or bought, when no received date) in the period.", a.addedByMonth);
    figure("asset-spend", "Asset spending", round(sum(assetSpendByMonth(a)), 2), pa ? round(sum(assetSpendByMonth(pa)), 2) : null, "money", null, "Purchase cost of assets bought in the period plus maintenance done in it.", assetSpendByMonth(a));
    figure("maintenance-cost", "Maintenance cost", round(sum(a.maintenanceCostByMonth), 2), pa ? round(sum(pa.maintenanceCostByMonth), 2) : null, "money", "down", "Cost of maintenance and repairs recorded in the period.", a.maintenanceCostByMonth);
    figure("maintenance-jobs", "Maintenance jobs", sum(a.maintenanceJobsByMonth), pa ? sum(pa.maintenanceJobsByMonth) : null, "count", null, "Maintenance and repair visits recorded in the period.", a.maintenanceJobsByMonth);
    figure("maintenance-due", "Maintenance due", a.now.maintenanceDue, null, "count", "down", "Scheduled maintenance overdue or due soon, today.");
    figure("warranty-ending", "Warranties ending", a.now.warrantyEndingSoon, null, "count", null, "Assets in service whose warranty ends in the next 90 days.");
  }

  const s = current.stock;
  const ps = previous?.stock ?? null;
  if (s) {
    if (s.issuedValueByMonth) {
      figure("stock-issued-value", "Stock given out", round(sum(s.issuedValueByMonth), 2), ps?.issuedValueByMonth ? round(sum(ps.issuedValueByMonth), 2) : null, "money", null, "Stock given out in the period at cost (issues that stand, not reversed).", s.issuedValueByMonth);
    }
    figure("stock-issues", "Stock issues", sum(s.issuesByMonth), ps ? sum(ps.issuesByMonth) : null, "count", null, "Times stock was given out in the period (not reversed).", s.issuesByMonth);
    if (s.receivedValueByMonth) {
      figure("stock-received-value", "Stock received", round(sum(s.receivedValueByMonth), 2), ps?.receivedValueByMonth ? round(sum(ps.receivedValueByMonth), 2) : null, "money", null, "Stock received from suppliers in the period, at cost.", s.receivedValueByMonth);
    }
    figure("stock-requests", "Stock requests", sum(s.requestsByMonth), ps ? sum(ps.requestsByMonth) : null, "count", null, "Requests for stock made in the period.", s.requestsByMonth);
    figure("stock-restock", "Items to restock", s.now.needRestock, null, "count", "down", "Stock items out, critical or at their reorder level today.");
  }
  return figures;
}

/** The four headline tiles: the most telling figures this viewer may see. */
export function resourceHeadlineFigures(figures: KeyFigure[]): KeyFigure[] {
  const byId = new Map(figures.map((figure) => [figure.id, figure]));
  const order = [
    "assets-in-service",
    "asset-spend",
    byId.has("stock-issued-value") ? "stock-issued-value" : "stock-issues",
    "stock-restock",
    "assets-in-use",
    "maintenance-cost",
    "stock-requests",
  ];
  return order.map((id) => byId.get(id)).filter((figure): figure is KeyFigure => Boolean(figure)).slice(0, 4);
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** How a money or count figure moved, in a short clause: "up 12% on a year earlier". */
function movement(figure: KeyFigure): string {
  const change = figureChange(figure);
  if (!change || change.direction === "same" || figure.previous == null) return "";
  if (figure.previous === 0) return ", with none a year earlier";
  return `, ${change.text.replace(/^[+−]/, "")} ${change.direction === "up" ? "more" : "less"} than a year earlier`;
}

/**
 * At most three plain sentences on what stands out, most important first.
 * Says nothing it cannot back with a figure on the page.
 */
export function resourceHeadlines(current: ResourceFacts, previous: ResourceFacts | null): Headline[] {
  const figures = resourceKeyFigures(current, previous);
  const byId = new Map(figures.map((figure) => [figure.id, figure]));
  const lines: Headline[] = [];

  const a = current.assets;
  if (a && a.now.inService > 0) {
    const use = utilisation(a);
    let text = `${plural(a.now.inService, "asset is", "assets are")} in service, ${formatFigure(use, "percent")} of them in use.`;
    if (a.now.inRepair > 0) text += ` ${plural(a.now.inRepair, "is", "are")} in repair.`;
    lines.push({ text, tone: "neutral" });
  }

  const spend = byId.get("asset-spend");
  if (spend?.value) {
    const maintenance = byId.get("maintenance-cost");
    const share = maintenance?.value ? Math.round((maintenance.value / spend.value) * 100) : 0;
    lines.push({
      tone: "neutral",
      text: `Assets cost ${formatFigure(spend.value, "money")}${movement(spend)}${share > 0 ? `; maintenance was ${share}% of it` : ""}.`,
    });
  }

  const s = current.stock;
  if (s) {
    const given = byId.get("stock-issued-value") ?? byId.get("stock-issues");
    const top = s.topItems[0];
    if (given?.value) {
      const amount = given.format === "money" ? `${formatFigure(given.value, "money")} of stock was given out` : `Stock was given out ${plural(given.value, "time", "times")}`;
      lines.push({ tone: "neutral", text: `${amount}${movement(given)}${top ? `; ${top.label} the most` : ""}.` });
    }
    if (s.now.needRestock > 0) {
      lines.push({
        tone: s.now.out > 0 ? "bad" : "neutral",
        text: `${plural(s.now.needRestock, "stock item needs", "stock items need")} restocking${s.now.out > 0 ? `, ${s.now.out} already out` : ""}.`,
      });
    } else if (s.now.items > 0) {
      lines.push({ tone: "good", text: "Every stock item is above its reorder level." });
    }
  }

  // Room for three: something out of stock beats the register line; otherwise the restock line goes.
  if (lines.length > 3) lines.splice(lines[lines.length - 1]!.tone === "bad" ? 0 : lines.length - 1, 1);
  return lines.slice(0, 3);
}
