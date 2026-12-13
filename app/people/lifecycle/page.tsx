import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { FilterBar, Pagination } from "@/src/components/app/collection";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { paginateRows, parsePageParam } from "@/src/lib/collection-url";
import { LifecycleOverviewList } from "@/src/modules/hr/components/lifecycle-overview-list";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getLifecycleOverviewPage, overviewQuery } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "People lifecycle" };
export const dynamic = "force-dynamic";

const BASE = "/people/lifecycle";
const PAGE_SIZE = 25;

export default async function PeopleLifecyclePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requirePeopleManageAccess();
  const params = await searchParams;
  const data = await getLifecycleOverviewPage(viewer, params);
  const { filters, people, stages, fields } = data;
  const shown = paginateRows(people, parsePageParam(params.page), PAGE_SIZE);
  return (
    <PageShell>
      <PeoplePageHeader
        title="People lifecycle"
        description="Who is joining, changing jobs or leaving, and what is still open for everyone else."
        actions={
          <>
            <Button nativeButton={false} variant="outline" render={<Link href={`/reports/people/lifecycle${overviewQuery(filters)}`} />}>Report</Button>
            <Button nativeButton={false} variant="outline" render={<Link href={`${BASE}/templates`} />}>Templates</Button>
          </>
        }
      />
      <nav aria-label="Stage" className="flex flex-wrap gap-2">
        {stages.map((s) => {
          const on = filters.stage === s.stage;
          return (
            <Link key={s.stage} href={`${BASE}${overviewQuery({ ...filters, stage: on ? undefined : s.stage })}`} aria-current={on ? "true" : undefined} className="rounded-lg border border-border bg-card px-3 py-2 text-sm hover:bg-muted/50 aria-[current=true]:border-primary aria-[current=true]:font-medium">
              {s.label} <span className="ml-1 text-muted-foreground tabular-nums">{s.count}</span>
            </Link>
          );
        })}
      </nav>
      <FilterBar searchPlaceholder="Search name or number" basePath={BASE} values={filters} fields={fields.filter((f) => f.options.length).map((f) => ({ ...f, type: "checkbox" as const }))} />
      {people.length === 0 ? <HubEmptyState message={Object.keys(filters).length ? "Nobody matches these filters." : "Nothing is open right now."} /> : (
        <>
          <LifecycleOverviewList people={shown.rows} />
          <Pagination url={{ basePath: BASE, params: filters }} page={shown.page} totalPages={shown.totalPages} total={shown.total} pageSize={PAGE_SIZE} itemLabel="person" itemLabelPlural="people" />
        </>
      )}
    </PageShell>
  );
}
