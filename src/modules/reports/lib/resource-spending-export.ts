import type { ResourceSpendingReport } from "@/src/modules/reports/data/get-resource-spending";
import { SPENDING_PERIOD_LABELS } from "@/src/modules/reports/lib/resource-spending";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

export function spendingRangeLabel(data: Pick<ResourceSpendingReport, "period" | "range">, allTime = SPENDING_PERIOD_LABELS.all): string {
  return data.range.from && data.range.to ? `${SPENDING_PERIOD_LABELS[data.period]} (${data.range.from} to ${data.range.to})` : allTime;
}

export function buildResourceSpendingExportTable(data: ResourceSpendingReport): ReportExportTable {
  const money = (header: string, key: string, width = 14) => ({ header, key, kind: "currency" as const, currency: data.currency, width });
  return {
    title: "Resource spending",
    sheetName: "Spending",
    emptyMessage: "Nothing was spent on assets in this period.",
    metadata: [
      { label: "Period", value: spendingRangeLabel(data) },
      { label: "Assets", value: String(data.rows.length) },
      ...(data.showsStockCost ? [] : [{ label: "Consumables", value: "Not shown: needs View stock costs" }]),
      ...(data.otherStock ?? []).map((o) => ({ label: `Stock issued ${o.label.toLowerCase()}`, value: o.value.toFixed(2) })),
    ],
    columns: [
      { header: "Asset number", key: "assetNumber", width: 16 },
      { header: "Asset", key: "label", width: 26 },
      { header: "Department", key: "department", width: 20 },
      money("Purchase", "acquisition"),
      money("Maintenance", "maintenance"),
      ...(data.showsStockCost ? [money("Consumables", "consumables")] : []),
      money("Total", "total"),
    ],
    rows: data.rows.map((r) => ({ assetNumber: r.assetNumber, label: r.label, department: r.department ?? "", acquisition: r.acquisition, maintenance: r.maintenance, consumables: r.consumables ?? undefined, total: r.total })),
    // No totals row on an empty table: the CSV and Excel then match line for line.
    totalsRow: data.rows.length === 0 ? undefined : { assetNumber: "Total", acquisition: data.totals.acquisition, maintenance: data.totals.maintenance, consumables: data.totals.consumables ?? undefined, total: data.totals.total },
  };
}
