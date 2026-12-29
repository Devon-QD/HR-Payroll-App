import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { BarList, MonthColumns } from "@/src/modules/reports/components/insights-charts";
import { Headlines, KpiBand, KpiTile, PeriodTabs, Scorecard, SectionTabs } from "@/src/modules/reports/components/insights-panels";
import { ReportPrintLink } from "@/src/modules/reports/components/report-layout";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { getResourceInsightsForViewer } from "@/src/modules/reports/data/get-resource-insights";
import { canSeePeopleInsights } from "@/src/modules/reports/data/get-viewer-reports";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";
import { parseInsightPeriod, periodLabel, type InsightPeriod } from "@/src/modules/reports/lib/insights-story";
import {
  resourceHeadlineFigures,
  resourceHeadlines,
  resourceKeyFigures,
} from "@/src/modules/reports/lib/resource-insights-story";

export const metadata: Metadata = { title: "Assets and stock insights" };
export const dynamic = "force-dynamic";

const BASE = "/reports/insights/resources";
const SPENDING_PERIOD: Record<InsightPeriod, string> = { "12m": "12-months", ytd: "this-year", "last-year": "last-year" };

function Panel({ children, testId, wide }: { children: React.ReactNode; testId?: string; wide?: boolean }) {
  return (
    <section className={`rounded-xl border border-border bg-card p-5${wide ? " lg:col-span-2" : ""}`} data-testid={testId}>
      {children}
    </section>
  );
}

function ReportLinks({ links }: { links: { href: string; label: string }[] }) {
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-testid="resource-insights-reports">
      <p className="mb-2 text-sm font-semibold text-heading">Reports behind these figures</p>
      <ul className="space-y-1.5 text-sm">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="font-medium text-primary underline-offset-2 hover:underline">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Reports → Insights → Assets and stock. The asset register, maintenance and
 * the stock ledger over a period, beside the same months a year earlier:
 * headline figures, what stands out, the scorecard and the trends, each
 * leading to the report behind it. Assets as far as the viewer's asset
 * access reaches; stock values only with inventory.cost.view.
 */
export default async function ResourceInsightsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const capabilities = await requireReportsHubAccess();
  if (!(await isFeatureEnabled("assets"))) notFound();
  const period = parseInsightPeriod((await searchParams).period);
  const view = await getResourceInsightsForViewer(period);
  if (!view) notFound();
  const { current: data, previous, stockCost } = view;
  const figures = resourceKeyFigures(data, previous);
  const lines = resourceHeadlines(data, previous);
  const query = period === "12m" ? "" : `?period=${period}`;
  const covers = periodLabel(data.months);
  const a = data.assets;
  const s = data.stock;
  const spendingHref = `/reports/assets/spending?period=${SPENDING_PERIOD[period]}`;
  const consumptionHref = `/reports/assets/consumption?period=${SPENDING_PERIOD[period]}`;
  const hrefs: Record<string, string | undefined> = {
    "assets-in-service": a ? "/reports/assets/register" : undefined,
    "assets-in-use": a ? "/reports/assets/unassigned" : undefined,
    "asset-spend": a ? spendingHref : undefined,
    "maintenance-cost": a ? spendingHref : undefined,
    "warranty-ending": a ? "/reports/assets/warranty" : undefined,
    "maintenance-due": a ? "/assets/attention" : undefined,
    "stock-issued-value": s ? consumptionHref : undefined,
    "stock-issues": s ? consumptionHref : undefined,
    "stock-restock": s ? "/assets?part=supplies&stock=attention" : undefined,
    "stock-requests": s ? "/assets/attention?view=requests" : undefined,
  };
  const value = stockCost ? "money" : "number";

  return (
    <PageShell size="lg">
      <PageHeader
        title="Assets and stock insights"
        description="What the organisation owns, what it costs to keep, and the stock it uses, compared with the same months a year earlier."
        actions={
          <>
            <ReportPrintLink href={`${BASE}/print${query}`} label="Print summary" />
            <ReportDownloadButton href={`${BASE}/export${query ? `${query}&` : "?"}format=xlsx`} />
          </>
        }
      />
      <div className="space-y-5" data-testid="resource-insights">
        {canSeePeopleInsights(capabilities) ? <SectionTabs section="resources" period={period} /> : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PeriodTabs period={period} basePath={BASE} />
          <p className="text-sm text-muted-foreground" data-testid="resource-insights-period">
            <span className="font-medium text-heading">{covers}</span>
            <span className="mx-1.5" aria-hidden>·</span>
            compared with {periodLabel(previous.months)}
          </p>
        </div>

        <KpiBand>
          {resourceHeadlineFigures(figures).map((figure, index) => (
            <KpiTile key={figure.id} figure={figure} href={hrefs[figure.id]} index={index} />
          ))}
        </KpiBand>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-4">
            <Headlines lines={lines} />
            <ReportLinks
              links={[
                ...(a
                  ? [
                      { href: "/reports/assets/register", label: "Asset register" },
                      { href: spendingHref, label: "Resource spending (purchase, maintenance, consumables)" },
                      { href: "/reports/assets/warranty", label: "Warranty expiry" },
                    ]
                  : []),
                ...(s ? [{ href: consumptionHref, label: "Stock consumption" }] : []),
              ]}
            />
          </div>
          <Scorecard figures={figures} periodLabel={covers} previousLabel="A year earlier" hrefs={hrefs} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {a ? (
            <>
              <Panel testId="resource-insights-spend">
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
              </Panel>
              <Panel testId="resource-insights-added">
                <MonthColumns
                  title="Assets added"
                  months={data.months}
                  series={[{ name: "Added", values: a.addedByMonth }]}
                  reference={previous.assets ? { name: "A year earlier", values: previous.assets.addedByMonth } : undefined}
                  colors={["teal"]}
                />
              </Panel>
              <Panel>
                <BarList title="Assets in service by type" rows={a.byCategory} color="blue" empty="No assets yet." />
                <div className="mt-4">
                  <BarList title="By status" rows={a.byStatus} color="pink" empty="No assets yet." />
                </div>
              </Panel>
              <Panel>
                <BarList title="Assets in service by department" rows={a.byDepartment} color="teal" empty="No assets yet." />
              </Panel>
              <Panel testId="resource-insights-maintenance">
                <MonthColumns
                  title="Maintenance jobs"
                  months={data.months}
                  series={[{ name: "Jobs", values: a.maintenanceJobsByMonth }]}
                  reference={previous.assets ? { name: "A year earlier", values: previous.assets.maintenanceJobsByMonth } : undefined}
                  colors={["amber"]}
                />
              </Panel>
              <Panel>
                <BarList title="Assets that cost the most" rows={a.topCost} valueFormat="money" color="orange" empty="No purchases or maintenance in this period." />
              </Panel>
            </>
          ) : null}
          {s ? (
            <>
              <Panel testId="resource-insights-stock">
                <MonthColumns
                  title={stockCost ? "Stock given out and received (at cost)" : "Stock given out"}
                  months={data.months}
                  series={
                    stockCost && s.issuedValueByMonth && s.receivedValueByMonth
                      ? [
                          { name: "Given out", values: s.issuedValueByMonth },
                          { name: "Received", values: s.receivedValueByMonth },
                        ]
                      : [{ name: "Issues", values: s.issuesByMonth }]
                  }
                  reference={!stockCost && previous.stock ? { name: "A year earlier", values: previous.stock.issuesByMonth } : undefined}
                  colors={stockCost ? ["orange", "teal"] : ["orange"]}
                  valueFormat={value}
                />
              </Panel>
              <Panel testId="resource-insights-requests">
                <MonthColumns
                  title="Stock requests"
                  months={data.months}
                  series={[{ name: "Requests", values: s.requestsByMonth }]}
                  reference={previous.stock ? { name: "A year earlier", values: previous.stock.requestsByMonth } : undefined}
                  colors={["pink"]}
                />
              </Panel>
              <Panel>
                <BarList
                  title={stockCost ? "Top items given out (value)" : "Top items given out (times)"}
                  rows={s.topItems}
                  valueFormat={value}
                  color="orange"
                  empty="No stock given out in this period."
                />
              </Panel>
              <Panel>
                <BarList title="Given out by department" rows={s.byDepartment} valueFormat={value} color="teal" empty="No stock given out in this period." />
                <div className="mt-4">
                  <BarList title="Given out to" rows={s.byRecipient} valueFormat={value} color="blue" empty="No stock given out in this period." />
                </div>
              </Panel>
              <Panel>
                <BarList title="Given to machines, by equipment type" rows={s.byEquipmentType} valueFormat={value} color="pink" empty="No stock given out to machines in this period." />
                <div className="mt-4">
                  <BarList title="Given to machines, by brand" rows={s.byBrand} valueFormat={value} color="amber" empty="No stock given out to machines in this period." />
                </div>
              </Panel>
            </>
          ) : null}
        </div>
      </div>
    </PageShell>
  );
}
