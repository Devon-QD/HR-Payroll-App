import type { Metadata } from "next";

import {
  ReportPrintEmptyState,
  ReportPrintSection,
  ReportPrintTable,
  ReportPrintTableCell,
  ReportPrintTableRow,
} from "@/src/modules/reports/components/report-print-table";
import { spendingMoney } from "@/src/modules/reports/components/resource-spending-report";
import { getStockConsumptionReport, parseConsumptionBy } from "@/src/modules/reports/data/get-stock-consumption";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";
import { CONSUMPTION_BY_LABELS } from "@/src/modules/reports/lib/stock-consumption";

export const metadata: Metadata = { title: "Print stock consumption" };
export const dynamic = "force-dynamic";

export default async function StockConsumptionPrintPage({ searchParams }: { searchParams: Promise<{ period?: string; by?: string }> }) {
  await requireReportAccess(findReportDefinition("stock-consumption")!);
  const params = await searchParams;
  const data = await getStockConsumptionReport(parseSpendingPeriod(params.period), parseConsumptionBy(params.by));
  const byItem = data.by === "item";
  const labels = CONSUMPTION_BY_LABELS[data.by];
  return (
    <ReportPrintPage title="Stock consumption" metaLines={[spendingRangeLabel(data, "All time"), labels.button, `${data.totals.issues} issues${data.showsCost ? `, ${spendingMoney(data.totals.value, "TTD")}` : ""}`]}>
      <ReportPrintSection>
        {data.rows.length === 0 ? (
          <ReportPrintEmptyState message="No stock was given out in this period." />
        ) : (
          <ReportPrintTable headers={[labels.header, ...(byItem ? ["Quantity"] : []), "Issues", ...(data.showsCost ? ["Value"] : [])]}>
            {data.rows.map((r) => (
              <ReportPrintTableRow key={r.key}>
                <ReportPrintTableCell>
                  {r.label}
                  {r.detail ? ` · ${r.detail}` : ""}
                </ReportPrintTableCell>
                {byItem ? (
                  <ReportPrintTableCell>
                    {(r.quantity ?? 0).toLocaleString("en-TT")} {r.unit?.toLowerCase()}
                  </ReportPrintTableCell>
                ) : null}
                <ReportPrintTableCell>{r.issues}</ReportPrintTableCell>
                {data.showsCost ? <ReportPrintTableCell>{spendingMoney(r.value, "TTD")}</ReportPrintTableCell> : null}
              </ReportPrintTableRow>
            ))}
          </ReportPrintTable>
        )}
      </ReportPrintSection>
    </ReportPrintPage>
  );
}
