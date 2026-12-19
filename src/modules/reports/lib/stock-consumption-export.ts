import type { StockConsumptionReport } from "@/src/modules/reports/data/get-stock-consumption";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";

export function buildStockConsumptionExportTable(data: StockConsumptionReport): ReportExportTable {
  const byItem = data.by === "item";
  return {
    title: "Stock consumption",
    sheetName: "Consumption",
    emptyMessage: "No stock was given out in this period.",
    metadata: [
      { label: "Period", value: spendingRangeLabel(data, "All time") },
      { label: "Grouped by", value: byItem ? "Item" : "Who received it" },
      { label: "Issues", value: String(data.totals.issues) },
      ...(data.showsCost ? [] : [{ label: "Value", value: "Not shown: needs View stock costs" }]),
    ],
    columns: [
      { header: byItem ? "Item" : "Received by", key: "label", width: 28 },
      { header: byItem ? "SKU" : "Kind", key: "detail", width: 16 },
      ...(byItem ? [{ header: "Quantity", key: "quantity", kind: "number" as const, width: 12 }, { header: "Unit", key: "unit", width: 10 }] : []),
      { header: "Issues", key: "issues", kind: "integer" as const, width: 10 },
      ...(data.showsCost ? [{ header: "Value", key: "value", kind: "currency" as const, width: 14 }] : []),
    ],
    rows: data.rows.map((r) => ({ label: r.label, detail: r.detail ?? "", quantity: r.quantity ?? undefined, unit: r.unit ?? "", issues: r.issues, value: r.value ?? undefined })),
    totalsRow: data.rows.length === 0 ? undefined : { label: "Total", value: data.totals.value ?? undefined },
  };
}
