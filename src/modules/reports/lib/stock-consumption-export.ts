import type { StockConsumptionReport } from "@/src/modules/reports/data/get-stock-consumption";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";
import { CONSUMPTION_BY_LABELS } from "@/src/modules/reports/lib/stock-consumption";

export function buildStockConsumptionExportTable(data: StockConsumptionReport): ReportExportTable {
  const byItem = data.by === "item";
  const labels = CONSUMPTION_BY_LABELS[data.by];
  return {
    title: "Stock consumption",
    sheetName: "Consumption",
    emptyMessage: "No stock was given out in this period.",
    metadata: [
      { label: "Period", value: spendingRangeLabel(data, "All time") },
      { label: "Grouped by", value: labels.grouped },
      { label: "Issues", value: String(data.totals.issues) },
      ...(data.showsCost ? [] : [{ label: "Value", value: "Not shown: needs View stock costs" }]),
    ],
    columns: [
      { header: labels.header, key: "label", width: 28 },
      ...(labels.detail ? [{ header: labels.detail, key: "detail", width: 24 }] : []),
      ...(byItem ? [{ header: "Quantity", key: "quantity", kind: "number" as const, width: 12 }, { header: "Unit", key: "unit", width: 10 }] : []),
      { header: "Issues", key: "issues", kind: "integer" as const, width: 10 },
      ...(data.showsCost ? [{ header: "Value", key: "value", kind: "currency" as const, width: 14 }] : []),
    ],
    rows: data.rows.map((r) => ({ label: r.label, detail: r.detail ?? "", quantity: r.quantity ?? undefined, unit: r.unit ?? "", issues: r.issues, value: r.value ?? undefined })),
    totalsRow: data.rows.length === 0 ? undefined : { label: "Total", value: data.totals.value ?? undefined },
  };
}
