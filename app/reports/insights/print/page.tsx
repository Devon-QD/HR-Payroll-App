import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MonthColumns } from "@/src/modules/reports/components/insights-charts";
import { Headlines, KpiBand, KpiTile, Scorecard } from "@/src/modules/reports/components/insights-panels";
import { getInsightsForViewer } from "@/src/modules/reports/data/get-viewer-reports";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import {
  INSIGHT_PERIODS,
  insightHeadlines,
  keyFigures,
  parseInsightPeriod,
  periodLabel,
} from "@/src/modules/reports/lib/insights-story";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print people and payroll insights" };
export const dynamic = "force-dynamic";

/**
 * A one-page summary of People and payroll insights for a meeting: the
 * headline figures, what stands out, the scorecard with how each figure is
 * worked out, and two trends. Same access and period as the page.
 */
export default async function InsightsPrintPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const period = parseInsightPeriod((await searchParams).period);
  const view = await getInsightsForViewer(await requireReportsHubAccess(), period);
  if (!view) notFound();
  const { current: data, previous } = view;
  const figures = keyFigures(data, previous);
  const byId = new Map(figures.map((figure) => [figure.id, figure]));
  const headline = ["headcount", "turnover", byId.has("gross") ? "gross" : "leavers", "leave-per-person"]
    .map((id) => byId.get(id))
    .filter((figure) => figure != null);

  return (
    <ReportPrintPage
      title="People and payroll insights"
      metaLines={[
        `${INSIGHT_PERIODS.find((option) => option.id === period)!.label}: ${periodLabel(data.months)}`,
        `Compared with ${periodLabel(previous.months)}`,
        "Staff only; payroll and expenses are totals, never individual pay.",
      ]}
    >
      <div className="space-y-4 [&_section]:break-inside-avoid" data-testid="insights-print">
        <KpiBand>
          {headline.map((figure) => (
            <KpiTile key={figure.id} figure={figure} />
          ))}
        </KpiBand>
        <Headlines lines={insightHeadlines(data, previous)} />
        <Scorecard figures={figures} periodLabel="This period" previousLabel="A year earlier" compact />
        <div className="grid grid-cols-2 gap-4 [&_details]:hidden">
          <section className="rounded-xl border border-border bg-card p-4">
            <MonthColumns
              title="Headcount at month end"
              months={data.months}
              series={[{ name: "Headcount", values: data.people.headcountByMonth }]}
              reference={{ name: "A year earlier", values: previous.people.headcountByMonth }}
              colors={["blue"]}
            />
          </section>
          <section className="rounded-xl border border-border bg-card p-4">
            <MonthColumns
              title="Starters and leavers"
              months={data.months}
              series={[
                { name: "Starters", values: data.people.startersByMonth },
                { name: "Leavers", values: data.people.leaversByMonth },
              ]}
              colors={["teal", "orange"]}
            />
          </section>
        </div>
      </div>
    </ReportPrintPage>
  );
}
