import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { BarList, MonthColumns } from "@/src/modules/reports/components/insights-charts";
import { Headlines, KpiBand, KpiTile, PeriodTabs, Scorecard, SectionTabs } from "@/src/modules/reports/components/insights-panels";
import { ReportPrintLink } from "@/src/modules/reports/components/report-layout";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import type { Insights } from "@/src/modules/reports/data/get-insights";
import { canSeeResourceInsights } from "@/src/modules/reports/data/get-resource-insights";
import { getInsightsForViewer } from "@/src/modules/reports/data/get-viewer-reports";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { monthEnd } from "@/src/modules/reports/lib/insights-math";
import {
  insightHeadlines,
  keyFigures,
  parseInsightPeriod,
  periodLabel,
  type KeyFigure,
} from "@/src/modules/reports/lib/insights-story";
import { canAccessReport, findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = { title: "People and payroll insights" };
export const dynamic = "force-dynamic";

const BASE = "/reports/insights";

function Panel({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-testid={testId}>
      {children}
    </section>
  );
}

/** Where each figure and each month leads, for reports this viewer may open. */
function linksFor(viewer: UserCapabilities, data: Insights) {
  const may = (id: string) => {
    const report = findReportDefinition(id);
    return report ? canAccessReport(viewer, report.permissions) : false;
  };
  const months = data.months;
  const range = (from: string, to: string) => `dateFrom=${from}&dateTo=${to}`;
  const whole = range(`${months[0]}-01`, monthEnd(months[months.length - 1]!));
  const startersLeavers = may("starters-leavers") ? `/reports/people/starters-leavers?${whole}` : undefined;
  const leaveRegister = may("leave-register") ? `/reports/people/leave-register?${whole}` : undefined;
  const figures: Partial<Record<KeyFigure["id"], string>> = {
    headcount: may("headcount") ? "/reports/people/headcount" : undefined,
    starters: startersLeavers,
    leavers: startersLeavers,
    turnover: startersLeavers,
    "first-year": startersLeavers,
    "leave-per-person": leaveRegister,
    gross: may("monthly-payroll") ? "/reports/payroll/monthly" : undefined,
    "monthly-gross": may("monthly-payroll") ? "/reports/payroll/monthly" : undefined,
  };
  const perMonth = (report: string, path: string) =>
    may(report) ? months.map((m) => `${path}?${range(`${m}-01`, monthEnd(m))}`) : undefined;
  return {
    figures,
    startersLeaversMonths: perMonth("starters-leavers", "/reports/people/starters-leavers"),
    leaveMonths: perMonth("leave-register", "/reports/people/leave-register"),
  };
}

/** The four headline tiles: the most telling figures this viewer may see. */
function headlineFigures(figures: KeyFigure[]): KeyFigure[] {
  const byId = new Map(figures.map((figure) => [figure.id, figure]));
  const order = ["headcount", "turnover", byId.has("gross") ? "gross" : "leavers", "leave-per-person"];
  return order.map((id) => byId.get(id)).filter((figure): figure is KeyFigure => Boolean(figure));
}

/**
 * Reports → People and payroll insights. A chosen period (last 12 months,
 * this year, last year) beside the same months a year earlier: headline
 * figures, what stands out, the scorecard and the trends, each leading to
 * the records behind it. People figures are staff only (never Board
 * members); payroll and expenses only for payroll and the executive roles,
 * and only ever as totals.
 */
export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const capabilities = await requireReportsHubAccess();
  const period = parseInsightPeriod((await searchParams).period);
  const [view, showResources] = await Promise.all([
    getInsightsForViewer(capabilities, period),
    isFeatureEnabled("assets").then((on) => on && canSeeResourceInsights()),
  ]);
  if (!view) {
    // Asset and stock people without people reports land on their own insights.
    if (showResources) redirect(`/reports/insights/resources${period === "12m" ? "" : `?period=${period}`}`);
    notFound();
  }
  const { current: data, previous } = view;
  const p = data.people;
  const figures = keyFigures(data, previous);
  const lines = insightHeadlines(data, previous);
  const links = linksFor(capabilities, data);
  const query = period === "12m" ? "" : `?period=${period}`;
  const covers = periodLabel(data.months);
  const before = periodLabel(previous.months);

  return (
    <PageShell size="lg">
      <PageHeader
        title="People and payroll insights"
        description="How the organisation is changing, compared with the same months a year earlier. Staff only (Board members are not counted); payroll and expenses are totals, never individual pay."
        actions={
          <>
            <ReportPrintLink href={`${BASE}/print${query}`} label="Print summary" />
            <ReportDownloadButton href={`${BASE}/export${query ? `${query}&` : "?"}format=xlsx`} />
          </>
        }
      />
      <div className="space-y-5" data-testid="insights">
        {showResources ? <SectionTabs section="people" period={period} /> : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PeriodTabs period={period} basePath={BASE} />
          <p className="text-sm text-muted-foreground" data-testid="insights-period">
            <span className="font-medium text-heading">{covers}</span>
            <span className="mx-1.5" aria-hidden>·</span>
            compared with {before}
          </p>
        </div>

        <KpiBand>
          {headlineFigures(figures).map((figure, index) => (
            <KpiTile key={figure.id} figure={figure} href={links.figures[figure.id]} index={index} />
          ))}
        </KpiBand>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-4">
            <Headlines lines={lines} />
            <Panel testId="insights-ending">
              <p className="mb-2 text-sm font-semibold text-heading">Ending soon</p>
              {data.endingSoon.length ? (
                <ul className="divide-y divide-border text-sm">
                  {data.endingSoon.map((item) => (
                    <li key={`${item.kind}-${item.href}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="min-w-0">
                        <Link href={item.href} className="font-medium text-heading hover:underline">
                          {item.name}
                        </Link>
                        <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge variant={item.kind === "Contract" ? "secondary" : "outline"}>{item.kind}</Badge>
                        <span className="tabular-nums">{formatDisplayDate(item.date)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No contracts end in the next 90 days and no probations in the next 60.</p>
              )}
            </Panel>
          </div>
          <Scorecard figures={figures} periodLabel={covers} previousLabel="A year earlier" hrefs={links.figures} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel testId="insights-headcount">
            <MonthColumns
              title="Headcount at month end"
              months={data.months}
              series={[{ name: "Headcount", values: p.headcountByMonth }]}
              reference={{ name: "A year earlier", values: previous.people.headcountByMonth }}
              colors={["blue"]}
            />
          </Panel>
          <Panel testId="insights-starters-leavers">
            <MonthColumns
              title="Starters and leavers"
              note={links.startersLeaversMonths ? "Click a month to see who" : undefined}
              months={data.months}
              series={[
                { name: "Starters", values: p.startersByMonth },
                { name: "Leavers", values: p.leaversByMonth },
              ]}
              colors={["teal", "orange"]}
              monthHrefs={links.startersLeaversMonths}
            />
          </Panel>
          <Panel>
            <BarList title="Staff by department" rows={p.byDepartment} color="blue" empty="No staff yet." />
          </Panel>
          <Panel testId="insights-leave">
            <MonthColumns
              title="Leave days taken"
              note={links.leaveMonths ? "Click a month to see the leave" : undefined}
              months={data.months}
              series={[{ name: "Days", values: data.leave.daysByMonth }]}
              reference={{ name: "A year earlier", values: previous.leave.daysByMonth }}
              valueFormat="days"
              colors={["pink"]}
              monthHrefs={links.leaveMonths}
            />
            <div className="mt-4">
              <BarList title="By leave type" rows={data.leave.byType} valueFormat="days" color="pink" unit=" days" empty="No leave taken yet." />
            </div>
          </Panel>
          {data.payroll ? (
            <>
              <Panel testId="insights-payroll">
                <MonthColumns
                  title="Payroll cost (posted runs)"
                  months={data.months}
                  series={[
                    { name: "Gross", values: data.payroll.grossByMonth },
                    { name: "Net", values: data.payroll.netByMonth },
                  ]}
                  colors={["blue", "teal"]}
                  valueFormat="money"
                />
              </Panel>
              <Panel>
                <BarList title="Gross pay by department" rows={data.payroll.byDepartment} valueFormat="money" color="teal" empty="No posted pay runs yet." />
              </Panel>
            </>
          ) : null}
          {data.expenses ? (
            <Panel testId="insights-expenses">
              <MonthColumns
                title="Expenses paid"
                months={data.months}
                series={[{ name: "Paid", values: data.expenses.paidByMonth }]}
                reference={previous.expenses ? { name: "A year earlier", values: previous.expenses.paidByMonth } : undefined}
                valueFormat="money"
                colors={["amber"]}
              />
              <div className="mt-4">
                <BarList title="By category" rows={data.expenses.byCategory} valueFormat="money" color="amber" empty="No expense claims paid yet." />
              </div>
            </Panel>
          ) : null}
        </div>
      </div>
    </PageShell>
  );
}
