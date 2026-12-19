import type { Metadata } from "next";

import {
  ReportPrintEmptyState,
  ReportPrintSection,
  ReportPrintSummaryGrid,
  ReportPrintTable,
  ReportPrintTableCell,
  ReportPrintTableRow,
} from "@/src/modules/reports/components/report-print-table";
import { spendingMoney } from "@/src/modules/reports/components/resource-spending-report";
import { getResourceSpendingReport } from "@/src/modules/reports/data/get-resource-spending";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";

export const metadata: Metadata = { title: "Print resource spending" };
export const dynamic = "force-dynamic";

export default async function ResourceSpendingPrintPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requireReportAccess(findReportDefinition("resource-spending")!);
  const data = await getResourceSpendingReport(parseSpendingPeriod((await searchParams).period));
  const m = (n: number | null) => spendingMoney(n, data.currency);
  return (
    <ReportPrintPage title="Resource spending" metaLines={[spendingRangeLabel(data), `${data.rows.length} asset${data.rows.length === 1 ? "" : "s"}`]}>
      <ReportPrintSummaryGrid
        items={[
          { label: "Total", value: m(data.totals.total) },
          { label: "Purchases", value: m(data.totals.acquisition) },
          { label: "Maintenance", value: m(data.totals.maintenance) },
          ...(data.showsStockCost ? [{ label: "Consumables", value: m(data.totals.consumables) }] : []),
        ]}
      />
      <ReportPrintSection>
        {data.rows.length === 0 ? (
          <ReportPrintEmptyState message="Nothing was spent on assets in this period." />
        ) : (
          <ReportPrintTable headers={["Asset", "Department", "Purchase", "Maintenance", ...(data.showsStockCost ? ["Consumables"] : []), "Total"]}>
            {data.rows.map((r) => (
              <ReportPrintTableRow key={r.id}>
                <ReportPrintTableCell>
                  {r.assetNumber} · {r.label}
                </ReportPrintTableCell>
                <ReportPrintTableCell>{r.department ?? "—"}</ReportPrintTableCell>
                <ReportPrintTableCell>{m(r.acquisition)}</ReportPrintTableCell>
                <ReportPrintTableCell>{m(r.maintenance)}</ReportPrintTableCell>
                {data.showsStockCost ? <ReportPrintTableCell>{m(r.consumables)}</ReportPrintTableCell> : null}
                <ReportPrintTableCell>{m(r.total)}</ReportPrintTableCell>
              </ReportPrintTableRow>
            ))}
          </ReportPrintTable>
        )}
      </ReportPrintSection>
    </ReportPrintPage>
  );
}
