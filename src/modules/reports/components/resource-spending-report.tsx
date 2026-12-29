import { ReportCompleteness } from "@/src/modules/reports/components/report-completeness";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { ResourceSpendingReport } from "@/src/modules/reports/data/get-resource-spending";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import { SPENDING_PERIOD_LABELS, SPENDING_PERIODS } from "@/src/modules/reports/lib/resource-spending";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";

export function spendingMoney(n: number | null, currency: string): string {
  if (n === null) return "—";
  return new Intl.NumberFormat("en-TT", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(n);
}

export function ResourceSpendingReportView({ data }: { data: ResourceSpendingReport }) {
  const m = (n: number | null) => spendingMoney(n, data.currency);
  const headers = ["Asset", "Department", "Purchase", "Maintenance", ...(data.showsStockCost ? ["Consumables"] : []), "Total"];
  return (
    <ReportLayout
      title="Resource spending"
      description="What each asset cost in the period: its purchase (when bought in the period), maintenance and the stock given to it. All time is the cost of ownership."
      actions={<ReportOverflowActions printHref={reportPrintHref("/reports/assets/spending", { period: data.period })} exportHref={`/reports/assets/spending/export?period=${data.period}`} />}
      filters={
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Showing <span className="font-medium text-foreground">{spendingRangeLabel(data)}</span>.
            {data.showsStockCost ? "" : " Consumables need View stock costs, so they are left out."}
          </p>
          <div className="flex flex-wrap gap-2">
            {SPENDING_PERIODS.map((p) => (
              <Button key={p} nativeButton={false} size="sm" variant={data.period === p ? "default" : "outline"} render={<Link href={`/reports/assets/spending?period=${p}`} />}>
                {SPENDING_PERIOD_LABELS[p]}
              </Button>
            ))}
          </div>
        </div>
      }
    >
      <ReportCompleteness details={["purchaseCost"]} />
      <ReportSummaryGrid
        items={[
          { label: "Total", value: m(data.totals.total) },
          { label: "Purchases", value: m(data.totals.acquisition) },
          { label: "Maintenance", value: m(data.totals.maintenance) },
          ...(data.showsStockCost ? [{ label: "Consumables", value: m(data.totals.consumables) }] : []),
        ]}
      />
      {data.otherStock && data.otherStock.length > 0 ? (
        <p className="mb-4 text-sm text-muted-foreground" data-testid="spending-other-stock">
          Stock not given to an asset in this period: {data.otherStock.map((o) => `${o.label.toLowerCase()} ${m(o.value)}`).join(", ")}.
        </p>
      ) : null}
      {data.rows.length === 0 ? (
        <ReportEmptyState message="Nothing was spent on assets in this period." hint="Try a longer period, or All time for the cost of ownership." />
      ) : (
        <ReportTable headers={headers}>
          {data.rows.map((r) => (
            <ReportTableRow key={r.id}>
              <ReportTableCell>
                <Link href={`/assets/${r.id}`} className="font-medium hover:underline">
                  {r.assetNumber}
                </Link>
                <div className="mt-0.5 text-xs text-muted-foreground">{r.label}</div>
              </ReportTableCell>
              <ReportTableCell className="text-xs">{r.department ?? "—"}</ReportTableCell>
              <ReportTableCell className="tabular-nums">{m(r.acquisition)}</ReportTableCell>
              <ReportTableCell className="tabular-nums">{m(r.maintenance)}</ReportTableCell>
              {data.showsStockCost ? <ReportTableCell className="tabular-nums">{m(r.consumables)}</ReportTableCell> : null}
              <ReportTableCell className="font-semibold tabular-nums">{m(r.total)}</ReportTableCell>
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
    </ReportLayout>
  );
}
