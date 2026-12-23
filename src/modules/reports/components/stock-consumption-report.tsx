import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { StockConsumptionReport } from "@/src/modules/reports/data/get-stock-consumption";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { spendingMoney } from "@/src/modules/reports/components/resource-spending-report";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import { SPENDING_PERIOD_LABELS, SPENDING_PERIODS } from "@/src/modules/reports/lib/resource-spending";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";
import { CONSUMPTION_BY_LABELS, CONSUMPTION_BYS } from "@/src/modules/reports/lib/stock-consumption";

const PERIOD_LABEL = (p: (typeof SPENDING_PERIODS)[number]) => (p === "all" ? "All time" : SPENDING_PERIOD_LABELS[p]);

export function StockConsumptionReportView({ data }: { data: StockConsumptionReport }) {
  const byItem = data.by === "item";
  const href = (period: string, by: string) => `/reports/assets/consumption?period=${period}&by=${by}`;
  const labels = CONSUMPTION_BY_LABELS[data.by];
  const headers = [labels.header, ...(byItem ? ["Quantity"] : []), "Issues", ...(data.showsCost ? ["Value"] : [])];
  return (
    <ReportLayout
      title="Stock consumption"
      description="Stock given out in the period. Reversed issues are left out. Value is at the cost recorded on each issue."
      actions={<ReportOverflowActions printHref={reportPrintHref("/reports/assets/consumption", { period: data.period, by: data.by })} exportHref={`/reports/assets/consumption/export?period=${data.period}&by=${data.by}`} />}
      filters={
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Showing <span className="font-medium text-foreground">{spendingRangeLabel(data, "All time")}</span>, by {labels.grouped.toLowerCase()}.
          </p>
          <div className="flex flex-wrap gap-2">
            {SPENDING_PERIODS.map((p) => (
              <Button key={p} nativeButton={false} size="sm" variant={data.period === p ? "default" : "outline"} render={<Link href={href(p, data.by)} />}>
                {PERIOD_LABEL(p)}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Group by">
            {CONSUMPTION_BYS.map((b) => (
              <Button key={b} nativeButton={false} size="sm" variant={data.by === b ? "secondary" : "ghost"} aria-pressed={data.by === b} render={<Link href={href(data.period, b)} />}>
                {CONSUMPTION_BY_LABELS[b].button}
              </Button>
            ))}
          </div>
        </div>
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Issues", value: data.totals.issues },
          { label: byItem ? "Items" : labels.header, value: data.rows.length },
          ...(data.showsCost ? [{ label: "Value", value: spendingMoney(data.totals.value, "TTD") }] : []),
        ]}
      />
      {data.rows.length === 0 ? (
        <ReportEmptyState message="No stock was given out in this period." hint="Try a longer period." />
      ) : (
        <ReportTable headers={headers}>
          {data.rows.map((r) => (
            <ReportTableRow key={r.key}>
              <ReportTableCell>
                {byItem ? (
                  <Link href={`/assets/inventory/items/${r.key}`} className="font-medium hover:underline">
                    {r.label}
                  </Link>
                ) : (
                  <span className="font-medium">{r.label}</span>
                )}
                {r.detail ? <div className="mt-0.5 text-xs text-muted-foreground">{r.detail}</div> : null}
              </ReportTableCell>
              {byItem ? (
                <ReportTableCell className="tabular-nums">
                  {(r.quantity ?? 0).toLocaleString("en-TT")} {r.unit?.toLowerCase()}
                </ReportTableCell>
              ) : null}
              <ReportTableCell className="tabular-nums">{r.issues}</ReportTableCell>
              {data.showsCost ? <ReportTableCell className="tabular-nums">{spendingMoney(r.value, "TTD")}</ReportTableCell> : null}
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
