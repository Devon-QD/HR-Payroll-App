import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BarList, MonthColumns } from "@/src/modules/reports/components/insights-charts";
import { getInsights } from "@/src/modules/reports/data/get-insights";
import { requireReportsHubAccess } from "@/src/modules/reports/data/require-reports-access";

export const metadata: Metadata = { title: "People and payroll insights" };
export const dynamic = "force-dynamic";

const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const days = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3" data-testid="insights-stat">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums text-heading">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Panel({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4" data-testid={testId}>
      {children}
    </section>
  );
}

/**
 * Reports → People and payroll insights: 12-month trends. People figures for
 * anyone with reports access (staff only, never Board members); payroll and
 * expense totals for payroll and the Executive / Finance manager roles.
 * Totals only, never individual pay.
 */
export default async function InsightsPage() {
  const capabilities = await requireReportsHubAccess();
  if (!capabilities.canAny("reports.view", "administration.view")) notFound();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) notFound();
  const executive = capabilities.roleCodes.some((code) => code === "EXECUTIVE" || code === "FINANCE_MANAGER");
  const data = await getInsights(organizationId, {
    includePayroll: executive || capabilities.canAny("payroll.view", "payroll.manage"),
    includeExpenses: executive || capabilities.canAny("payroll.manage", "people.manage"),
  });
  const p = data.people;
  const startersInPeriod = p.startersByMonth.reduce((a, b) => a + b, 0);
  const leaveDays = data.leave.daysByMonth.reduce((a, b) => a + b, 0);

  return (
    <PageShell size="lg">
      <PageHeader
        title="People and payroll insights"
        description="The last 12 months at a glance. Staff only (Board members are not counted in people figures); payroll and expenses are totals, never individual pay."
      />
      <div className="space-y-5" data-testid="insights">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Headcount now" value={String(p.headcountNow)} />
          <Stat label="Starters · leavers (12 months)" value={`${startersInPeriod} · ${p.leaversInPeriod}`} />
          <Stat label="Turnover (12 months)" value={`${p.turnoverPercent}%`} hint="Leavers ÷ average headcount" />
          {data.payroll ? (
            <Stat label="Gross pay (12 months)" value={money(data.payroll.totalGross)} />
          ) : (
            <Stat label="Leave taken (12 months)" value={`${days(leaveDays)} days`} />
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel testId="insights-headcount">
            <MonthColumns title="Headcount at month end" months={data.months} series={[{ name: "Headcount", values: p.headcountByMonth }]} />
          </Panel>
          <Panel testId="insights-starters-leavers">
            <MonthColumns
              title="Starters and leavers"
              months={data.months}
              series={[
                { name: "Starters", values: p.startersByMonth },
                { name: "Leavers", values: p.leaversByMonth },
              ]}
            />
          </Panel>
          <Panel>
            <BarList title="Staff by department" rows={p.byDepartment} empty="No staff yet." />
          </Panel>
          <Panel testId="insights-leave">
            <MonthColumns title="Leave days taken" months={data.months} series={[{ name: "Days", values: data.leave.daysByMonth }]} valueFormat="days" />
            <div className="mt-4">
              <BarList title="By leave type" rows={data.leave.byType} valueFormat="days" unit=" days" empty="No leave taken yet." />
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
                  valueFormat="money"
                />
              </Panel>
              <Panel>
                <BarList title="Gross pay by department (12 months)" rows={data.payroll.byDepartment} valueFormat="money" empty="No posted pay runs yet." />
              </Panel>
            </>
          ) : null}
          {data.expenses ? (
            <Panel testId="insights-expenses">
              <MonthColumns title="Expenses paid" months={data.months} series={[{ name: "Paid", values: data.expenses.paidByMonth }]} valueFormat="money" />
              <div className="mt-4">
                <BarList title="By category" rows={data.expenses.byCategory} valueFormat="money" empty="No expense claims paid yet." />
              </div>
            </Panel>
          ) : null}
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
      </div>
    </PageShell>
  );
}
