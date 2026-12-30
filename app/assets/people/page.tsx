import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Search, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/src/components/app/link";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { DepartmentsView } from "@/src/modules/assets/components/departments-view";
import { getPeopleHolding } from "@/src/modules/assets/data/get-people-holding";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { assetHolderAssetsHref } from "@/src/modules/assets/lib/asset-holder";
import { findPeople, itemsLine } from "@/src/modules/assets/lib/people-holding";
import { REPORT_CATEGORY_PERMISSIONS } from "@/src/config/app-modules";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { money } from "@/src/modules/inventory/components/inventory-ui";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getStockConsumptionReport } from "@/src/modules/reports/data/get-stock-consumption";
import { parseSpendingPeriod, SPENDING_PERIOD_LABELS, SPENDING_PERIODS, type SpendingPeriod } from "@/src/modules/reports/lib/resource-spending";

export const metadata: Metadata = { title: "People and usage" };
export const dynamic = "force-dynamic";

const LISTED = 200;
const TOP = 10;
const DESCRIPTION = {
  people: "Everyone who has equipment. Open a person for what they have, had and used.",
  departments: "Who to ask about each department's equipment.",
  usage: "Supplies given out: which departments used the most, and who or what they went to.",
} as const;
type View = keyof typeof DESCRIPTION;

/** Who has what, who answers for each department, and what each has used. */
export default async function PeopleAndUsagePage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; selected?: string; period?: string }> }) {
  const [asked, stock, capabilities, params] = await Promise.all([getAssetAccess(), getInventoryAccess(), getUserCapabilities(), searchParams]);
  const access = asked?.can("view") ? asked : null;
  const views: View[] = [...(access ? (["people", "departments"] as const) : []), ...(stock ? (["usage"] as const) : [])];
  const view = views.find((key) => key === params.view) ?? views[0];
  if (!view) notFound();
  const labels: Record<View, string> = { people: "Who has what", departments: "Departments", usage: "Supplies used" };

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader title="People and usage" description={DESCRIPTION[view]} icon={Users} actions={capabilities?.canAny(...REPORT_CATEGORY_PERMISSIONS.assets) ? <Button variant="outline" nativeButton={false} render={<Link href="/reports?category=assets" />}>Reports</Button> : undefined} />
      {views.length > 1 ? <WorkspaceEntityTabs ariaLabel="People and usage" tabs={views.map((key) => ({ id: key, label: labels[key], href: key === views[0] ? "/assets/people" : `/assets/people?view=${key}`, current: key === view }))} /> : null}
      {view === "people" && access ? <PeopleView people={await getPeopleHolding(access)} query={params.q ?? ""} /> : null}
      {view === "departments" && access ? <DepartmentsView access={access} selected={params.selected} /> : null}
      {view === "usage" ? <UsageView period={parseSpendingPeriod(params.period)} /> : null}
    </PageShell>
  );
}

function PeopleView({ people, query }: { people: Awaited<ReturnType<typeof getPeopleHolding>>; query: string }) {
  const found = findPeople(people, query);
  return (
    <div className="grid gap-4">
      <form action="/assets/people" role="search" className="flex flex-wrap gap-2">
        <Input name="q" defaultValue={query} aria-label="Find a person" placeholder="Name, department or what they have" className="h-10 min-w-0 flex-1 sm:max-w-md" />
        <Button type="submit" variant="outline" className="h-10">
          <Search aria-hidden />
          Find
        </Button>
      </form>
      {found.length === 0 ? (
        <HubEmptyState message={query ? "Nobody matches. Try fewer words." : "Nobody has equipment yet."} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card" data-testid="people-holding">
          {found.slice(0, LISTED).map((person) => (
            <li key={person.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="flex flex-wrap items-center gap-2 font-medium text-heading">
                  <Link href={assetHolderAssetsHref(person)} className="break-words underline-offset-4 hover:underline">{person.name}</Link>
                  {person.board ? <Badge variant="outline">Board</Badge> : null}
                  {person.overdue ? <Badge variant="destructive">{person.overdue === 1 ? "Loan overdue" : `${person.overdue} loans overdue`}</Badge> : null}
                </p>
                <p className="text-sm break-words text-muted-foreground">{[person.department, itemsLine(person.items)].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="text-sm font-medium tabular-nums">{`${person.items.length} ${person.items.length === 1 ? "item" : "items"}`}</span>
            </li>
          ))}
        </ul>
      )}
      {found.length > LISTED ? <p className="text-sm text-muted-foreground">{`Showing ${LISTED} of ${found.length}. Search to narrow the list.`}</p> : null}
    </div>
  );
}

async function UsageView({ period }: { period: SpendingPeriod }) {
  const [departments, receivers] = await Promise.all([getStockConsumptionReport(period, "department"), getStockConsumptionReport(period, "recipient")]);
  const report = (by: string, only?: string) => `/reports/assets/consumption?${new URLSearchParams({ period, by, ...(only ? { only } : {}) })}`;
  const list = (title: string, by: "department" | "recipient", rows: typeof departments.rows) => {
    const most = Math.max(1, ...rows.map((row) => row.value ?? row.issues));
    return (
      <section aria-label={title} className="rounded-xl border bg-card shadow-card">
        <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
          <h2 className="text-base font-semibold text-heading">{title}</h2>
          <Link href={report(by)} className="text-sm font-medium text-primary underline-offset-4 hover:underline">Full report</Link>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Nothing was given out.</p>
        ) : (
          <ul className="divide-y">
            {rows.slice(0, TOP).map((row) => (
              <li key={row.key} className="grid gap-1.5 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <Link href={report("item", `${by}:${row.key}`)} className="min-w-0 font-medium break-words underline-offset-4 hover:underline">{row.label}</Link>
                  <span className="shrink-0 text-sm tabular-nums">{row.value === null ? `${row.issues} ${row.issues === 1 ? "time" : "times"}` : `${money(row.value)} · ${row.issues} ${row.issues === 1 ? "time" : "times"}`}</span>
                </div>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(2, Math.round(((row.value ?? row.issues) / most) * 100))}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };
  return (
    <div className="grid gap-4" data-testid="supplies-used">
      <nav aria-label="Period" className="flex flex-wrap gap-2">
        {SPENDING_PERIODS.map((key) => (
          <Link key={key} href={`/assets/people?view=usage&period=${key}`} aria-current={key === period ? "page" : undefined} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${key === period ? "border-primary bg-primary/10 font-medium text-primary" : "bg-card text-muted-foreground hover:bg-muted"}`}>
            {SPENDING_PERIOD_LABELS[key]}
          </Link>
        ))}
      </nav>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {list("By department", "department", departments.rows)}
        {list("Who or what used the most", "recipient", receivers.rows)}
      </div>
    </div>
  );
}
