import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { BarList, MonthColumns } from "@/src/modules/reports/components/insights-charts";
import { Headlines, KpiBand, KpiTile, Scorecard } from "@/src/modules/reports/components/insights-panels";
import { getResourceInsightsForViewer } from "@/src/modules/reports/data/get-resource-insights";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { INSIGHT_PERIODS, parseInsightPeriod, periodLabel } from "@/src/modules/reports/lib/insights-story";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import {
  resourceHeadlineFigures,
  resourceHeadlines,
  resourceKeyFigures,
} from "@/src/modules/reports/lib/resource-insights-story";

export const metadata: Metadata = { title: "Print assets and stock insights" };
export const dynamic = "force-dynamic";

/**
 * A one-page summary of Assets and stock insights for a meeting: headline
 * figures, what stands out, the scorecard and two trends. Same access and
 * period as the page.
 */
export default async function ResourceInsightsPrintPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requireReportsHubAccess();
  if (!(await isFeatureEnabled("assets"))) notFound();
  const period = parseInsightPeriod((await searchParams).period);
  const view = await getResourceInsightsForViewer(period);
  if (!view) notFound();
  const { current: data, previous, stockCost } = view;
  const figures = resourceKeyFigures(data, previous);
  const a = data.assets;
  const s = data.stock;

  return (
    <ReportPrintPage
      title="Assets and stock insights"
      metaLines={[
        `${INSIGHT_PERIODS.find((option) => option.id === period)!.label}: ${periodLabel(data.months)}`,
        `Compared with ${periodLabel(previous.months)}`,
        "Figures marked “As of today” describe the register on the day printed.",
      ]}
    >
      <div className="space-y-4 [&_section]:break-inside-avoid" data-testid="resource-insights-print">
        <KpiBand>
          {resourceHeadlineFigures(figures).map((figure) => (
            <KpiTile key={figure.id} figure={figure} />
          ))}
        </KpiBand>
        <Headlines lines={resourceHeadlines(data, previous)} />
        <Scorecard figures={figures} periodLabel="This period" previousLabel="A year earlier" compact />
        <div className="grid grid-cols-2 gap-4 [&_details]:hidden">
          {a ? (
            <section className="rounded-xl border border-border bg-card p-4">
              <MonthColumns
                title="Asset spending"
                months={data.months}
                series={[
                  { name: "Purchases", values: a.purchaseCostByMonth },
                  { name: "Maintenance", values: a.maintenanceCostByMonth },
                ]}
                colors={["blue", "amber"]}
                valueFormat="money"
              />
            </section>
          ) : null}
          {s ? (
            <section className="rounded-xl border border-border bg-card p-4">
              <MonthColumns
                title={stockCost ? "Stock given out (at cost)" : "Stock given out"}
                months={data.months}
                series={[{ name: stockCost ? "Given out" : "Issues", values: (stockCost ? s.issuedValueByMonth : null) ?? s.issuesByMonth }]}
                colors={["orange"]}
                valueFormat={stockCost ? "money" : "number"}
              />
            </section>
          ) : null}
          {a ? (
            <section className="rounded-xl border border-border bg-card p-4">
              <BarList title="Assets in service by type" rows={a.byCategory} color="blue" empty="No assets yet." />
            </section>
          ) : null}
          {s ? (
            <section className="rounded-xl border border-border bg-card p-4">
              <BarList title="Top items given out" rows={s.topItems} valueFormat={stockCost ? "money" : "number"} color="orange" empty="No stock given out in this period." />
            </section>
          ) : null}
        </div>
      </div>
    </ReportPrintPage>
  );
}
