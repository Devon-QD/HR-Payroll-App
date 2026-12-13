import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import {
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getOrgLifecycleQueuePageData } from "@/src/modules/hr/data/get-org-lifecycle-queue-page";

export const metadata: Metadata = {
  title: "Hire / exit queue",
};

export const dynamic = "force-dynamic";

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("en-TT", {
    dateStyle: "medium",
  }).format(value);
}

type QueueItem = Awaited<
  ReturnType<typeof getOrgLifecycleQueuePageData>
>["items"][number];

const SORT_ACCESSORS: Record<string, (item: QueueItem) => string | number | Date> = {
  case: (item) => item.caseNumber ?? item.caseId,
  employee: (item) => item.employeeName,
  status: (item) => item.status,
  progress: (item) => item.progressPercent,
  opened: (item) => item.openedAt,
};

export default async function PeopleLifecycleQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; order?: string }>;
}) {
  const [data, params] = await Promise.all([
    getOrgLifecycleQueuePageData(),
    searchParams,
  ]);
  const sortField =
    params.sort && params.sort in SORT_ACCESSORS ? params.sort : undefined;
  const sortOrder = parseSortOrder(params.order);
  const rows = sortField
    ? sortRows(data.items, SORT_ACCESSORS[sortField], sortOrder)
    : data.items;
  const listUrl: ListUrlState = {
    basePath: "/people/lifecycle",
    params: { sort: sortField, order: sortField ? sortOrder : undefined },
  };

  return (
    <PageShell>
      <PeoplePageHeader
        title="Hire / exit queue"
        description="Open onboarding and offboarding cases across the organization."
        actions={
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/people/lifecycle/templates" />}
          >
            Templates
          </Button>
        }
      />

      <DataTable
        caption="Open hire and exit cases"
        rows={rows}
        getRowId={(item) => `${item.kind}-${item.caseId}`}
        rowHref={(item) => `/people/employees/${item.employeeId}/lifecycle`}
        rowLabel={(item) => `Open lifecycle for ${item.employeeName}`}
        url={listUrl}
        sort={{ field: sortField, order: sortOrder }}
        minWidthClassName="md:min-w-[720px]"
        empty={<HubEmptyState message="No open hire or exit cases right now." />}
        columns={[
          {
            id: "case",
            header: "Case",
            sortKey: "case",
            cell: (item) => (
              <div className="flex flex-col gap-1">
                <Badge variant="outline" className="w-fit">
                  {item.kind === "onboarding" ? "Onboarding" : "Offboarding"}
                </Badge>
                <span className="font-medium">
                  {item.caseNumber ?? item.caseId.slice(0, 8)}
                </span>
              </div>
            ),
          },
          {
            id: "employee",
            header: "Employee",
            sortKey: "employee",
            card: "subtitle",
            cell: (item) => (
              <span className="font-medium">
                {item.employeeNumber} — {item.employeeName}
              </span>
            ),
          },
          {
            id: "type",
            header: "Type",
            cellClassName: "text-muted-foreground",
            cell: (item) => (item.caseTypeOrReason ?? "—").replaceAll("_", " "),
          },
          {
            id: "status",
            header: "Status",
            sortKey: "status",
            cell: (item) => (
              <div className="flex flex-wrap items-center gap-2">
                <span>{item.status}</span>
                {item.atRisk ? (
                  <Badge variant="destructive" className="w-fit">
                    At risk
                  </Badge>
                ) : null}
              </div>
            ),
          },
          {
            id: "progress",
            header: "Progress",
            sortKey: "progress",
            align: "end",
            cellClassName: "tabular-nums",
            cell: (item) => `${item.progressPercent}%`,
          },
          {
            id: "opened",
            header: "Opened",
            sortKey: "opened",
            defaultOrder: "desc",
            nowrap: true,
            cellClassName: "text-muted-foreground",
            cell: (item) => formatDate(item.openedAt),
          },
          {
            id: "owner",
            header: "Owner",
            cellClassName: "text-muted-foreground",
            cell: (item) => item.ownerName ?? "—",
          },
        ]}
      />
    </PageShell>
  );
}
