import Link from "next/link";
import { CalendarDays, CircleCheck, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, Pagination, type DataTableColumn } from "@/src/components/app/collection";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { CalmCard } from "@/src/components/record/detail";
import { PageAlert } from "@/src/components/ui/page-alert";
import { leaveStatusBadgeVariant } from "@/src/config/ui-colors";
import { DecisionQueue } from "@/src/core/dashboard/decision-queue";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import type { ListUrlState } from "@/src/lib/collection-url";
import { formatDisplayDate } from "@/src/lib/format";
import { LeaveListFilterRow } from "@/src/modules/hr/components/leave-list-filter-row";
import { LeaveRequestDeleteAction } from "@/src/modules/hr/components/leave-request-delete-action";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { LEAVE_LIST_PAGE_SIZE, type LeaveHub, type LeaveHubAway, type LeaveHubRow } from "@/src/modules/hr/data/get-leave-hub";
import type { VacationForfeitureQueueItem } from "@/src/modules/hr/data/get-vacation-forfeiture-queue";
import type { VacationForfeitureWarning } from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import { buildLeaveBalancesUrl } from "@/src/modules/hr/lib/leave-balances-url";
import { hasLeaveListFilters, LEAVE_STATUS_FILTERS, type LeaveListFilters } from "@/src/modules/hr/lib/leave-list-filters";
import { leaveStatusLabel } from "@/src/modules/hr/lib/leave-status-label";
import { PEOPLE_HEADER_ACTIONS_SLOT_CLASS, PEOPLE_SHELL_SIZE } from "@/src/modules/hr/lib/people-shell";
import { LeaveWaitingCards, leaveDecisions } from "@/src/modules/workflow/components/leave-waiting-cards";
import type { ApprovalsQueue } from "@/src/modules/workflow/data/get-leave-approvals-queue";
import type { LeaveQueueContext } from "@/src/modules/workflow/data/get-leave-queue-context";

/** People in "Away now and next" before it hands over to the full list or Who's Out. */
const AWAY_SHOWN = 6;

const formatDays = (value: number) => value.toLocaleString("en-TT", { maximumFractionDigits: 2 });
const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;
const dates = (row: LeaveHubRow) => {
  const [first, last] = [formatDisplayDate(row.startDate), formatDisplayDate(row.endDate)];
  return first === last ? first : `${first} – ${last}`;
};
const labelOf = (row: LeaveHubRow) => `${row.requestNumber ?? row.employeeName} · ${row.leaveTypeName}`;

function Person({ row, detail }: { row: LeaveHubRow; detail: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <PersonAvatar name={row.employeeName} size="small" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{row.employeeName}</span>
        <span className="block truncate text-xs font-normal text-muted-foreground">{detail}</span>
      </span>
    </span>
  );
}

function StatusBadge({ row }: { row: LeaveHubRow }) {
  return <Badge variant={leaveStatusBadgeVariant(row.status)}>{leaveStatusLabel(row.status, row.leaveTypeCategory)}</Badge>;
}

function AwayCard({ now, next }: { now: LeaveHubAway[]; next: LeaveHubAway[] }) {
  // Someone away now with more leave coming is shown once, as away now.
  const seen = new Set<string>();
  const shown = [...now, ...next].filter((row) => !seen.has(row.employeeId) && Boolean(seen.add(row.employeeId))).slice(0, AWAY_SHOWN);
  const nowIds = new Set(now.map((row) => row.id));
  const away = new Set(now.map((row) => row.employeeId)).size;
  return (
    <CalmCard
      title="Away now and next"
      meta={
        away > AWAY_SHOWN ? (
          <Link href="/people/leave?view=on-leave" className="text-sm text-muted-foreground hover:underline">
            All {people(away)} away now
          </Link>
        ) : undefined
      }
      action={{ href: "/people/leave/calendar", label: "Open Who’s Out" }}
      data-testid="leave-away"
    >
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody is away today or in the next 30 days.</p>
      ) : (
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((row) => (
            <li key={row.id} className="min-w-0 text-sm">
              <Link href={`/people/leave/${row.id}`} className="block rounded-md hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <Person row={row} detail={nowIds.has(row.id) ? `Away now, back ${formatDisplayDate(row.backOn)}` : `Away ${dates(row)}`} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CalmCard>
  );
}

/** Contracts ending soon with vacation that will be lost. HR only. */
function UseOrLoseCard({ items }: { items: VacationForfeitureQueueItem[] }) {
  return (
    <CalmCard
      id="vacation-forfeiture"
      title={`Vacation to use or lose (${items.length})`}
      meta={<span className="text-xs text-muted-foreground">Contracts ending soon with vacation that cannot carry over</span>}
    >
      <DataTable
        caption="Vacation to use or lose"
        rows={items}
        getRowId={(item) => item.contractId}
        cardLayout="list"
        columns={[
          {
            id: "person",
            header: "Person",
            cell: (item) => (
              <>
                <p className="font-medium">{item.employeeName}</p>
                <p className="text-xs font-normal text-muted-foreground">{[item.employeeNumber, item.contractNumber, item.jobTitle].filter(Boolean).join(" · ")}</p>
              </>
            ),
          },
          { id: "left", header: "Vacation left", cell: (item) => `${formatDays(Number(item.availableDays))} day${Number(item.availableDays) === 1 ? "" : "s"}` },
          {
            id: "ends",
            header: "Contract ends",
            cell: (item) => (
              <span className={item.isUrgent ? "font-medium text-destructive" : undefined}>
                {formatDisplayDate(item.contractEndDateIso)}
                {item.daysUntilEnd < 0 ? " (ended)" : ""}
              </span>
            ),
          },
          {
            id: "balances",
            header: <span className="sr-only">Balances</span>,
            label: "",
            align: "end",
            card: "badges",
            interactive: true,
            cell: (item) => (
              <Button
                nativeButton={false}
                variant="outline"
                size="sm"
                render={<Link href={buildLeaveBalancesUrl({ employeeId: item.employeeId, focus: "forfeiture" })} aria-label={`Balances of ${item.employeeName}`} />}
              >
                Balances
              </Button>
            ),
          },
        ]}
      />
    </CalmCard>
  );
}

function requestColumns(canDelete: boolean): DataTableColumn<LeaveHubRow>[] {
  return [
    {
      id: "person",
      header: "Person",
      sortKey: "employee",
      cell: (row) => <Person row={row} detail={row.requestNumber ?? "Leave request"} />,
    },
    { id: "type", header: "Type", sortKey: "type", card: "subtitle", cell: (row) => row.leaveTypeName },
    { id: "dates", header: "Dates", sortKey: "start", defaultOrder: "desc", card: "subtitle", cell: dates },
    { id: "days", header: "Days", sortKey: "days", defaultOrder: "desc", align: "end", card: "hidden", cellClassName: "tabular-nums", cell: (row) => formatDays(row.days) },
    { id: "status", header: "Status", sortKey: "status", card: "badges", cell: (row) => <StatusBadge row={row} /> },
    ...(canDelete
      ? [
          {
            id: "actions",
            header: <span className="sr-only">Actions</span>,
            label: "Actions",
            interactive: true,
            align: "end" as const,
            card: "hidden" as const,
            headerClassName: "w-14",
            cell: (row: LeaveHubRow) => (
              <LeaveRequestDeleteAction
                leaveRequestId={row.id}
                requestLabel={labelOf(row)}
                redirectOnSuccess={false}
                menuLabel={`Actions for ${labelOf(row)}`}
                testId={`leave-request-row-${row.id}`}
                leadingItems={[{ key: "open", label: "Open request", href: `/people/leave/${row.id}` }]}
              />
            ),
          },
        ]
      : []),
  ];
}

function AllRequests({ hub, filters }: { hub: LeaveHub; filters: LeaveListFilters }) {
  const sort = filters.sort ?? undefined;
  const order = sort ? filters.order : undefined;
  const url: ListUrlState = {
    basePath: "/people/leave",
    params: {
      q: filters.q || undefined,
      year: filters.year ? String(filters.year) : undefined,
      type: filters.typeId ?? undefined,
      status: filters.status ?? undefined,
      sort,
      order,
      page: hub.page > 1 ? String(hub.page) : undefined,
    },
  };
  return (
    <CalmCard title="All requests" data-testid="leave-all-requests">
      <LeaveListFilterRow
        q={filters.q}
        year={filters.year ? String(filters.year) : ""}
        type={filters.typeId ?? ""}
        status={filters.status ?? ""}
        years={hub.years.map((year) => ({ value: String(year), label: String(year) }))}
        types={hub.types.map((type) => ({ value: type.id, label: type.name }))}
        statuses={Object.entries(LEAVE_STATUS_FILTERS).map(([value, { label }]) => ({ value, label }))}
        keep={{ sort, order }}
      />
      <DataTable
        caption="All leave requests"
        rows={hub.requests}
        getRowId={(row) => row.id}
        rowHref={(row) => `/people/leave/${row.id}`}
        rowLabel={(row) => `Open ${labelOf(row)}`}
        url={url}
        sort={{ field: sort, order: filters.order }}
        cardLayout="list"
        columns={requestColumns(hub.canManageLeave)}
        empty={
          <HubEmptyState
            message={
              hasLeaveListFilters(filters)
                ? "No leave matches. Change the search or filters."
                : hub.canManageLeave
                  ? "No leave requests yet. Add one with Request leave for someone."
                  : "No leave requests yet."
            }
          />
        }
      />
      {hub.total > 0 ? (
        <Pagination url={url} page={hub.page} totalPages={hub.totalPages} total={hub.total} pageSize={LEAVE_LIST_PAGE_SIZE} itemLabel="request" />
      ) : null}
    </CalmCard>
  );
}

function OnLeaveNow({ rows }: { rows: LeaveHubAway[] }) {
  return (
    <CalmCard title={`Away now (${rows.length})`} action={{ href: "/people/leave", label: "Back to Leave" }}>
      <DataTable
        caption="Away now"
        rows={rows}
        getRowId={(row) => row.id}
        rowHref={(row) => `/people/leave/${row.id}`}
        rowLabel={(row) => `Open ${labelOf(row)}`}
        url={{ basePath: "/people/leave", params: { view: "on-leave" } }}
        cardLayout="list"
        empty={<HubEmptyState message="Nobody is away today." />}
        columns={[
          { id: "person", header: "Person", cell: (row) => <Person row={row} detail={row.employeeNumber} /> },
          { id: "type", header: "Type", card: "subtitle", cell: (row) => row.leaveTypeName },
          { id: "dates", header: "Dates", card: "subtitle", cell: dates },
          { id: "back", header: "Back", cell: (row) => formatDisplayDate(row.backOn) },
        ]}
      />
    </CalmCard>
  );
}

export function LeaveWorkspace({
  hub,
  filters,
  queue,
  context,
  view = "default",
  vacationForfeitureWarning = null,
  vacationForfeitureQueue = [],
}: {
  hub: LeaveHub;
  filters: LeaveListFilters;
  /** What waits on the viewer; null for people who decide no leave. */
  queue: ApprovalsQueue | null;
  context: Map<string, LeaveQueueContext>;
  view?: "default" | "on-leave";
  vacationForfeitureWarning?: VacationForfeitureWarning | null;
  vacationForfeitureQueue?: VacationForfeitureQueueItem[];
}) {
  const mine = queue?.rows ?? [];
  const away = new Set(hub.awayNow.map((row) => row.employeeId)).size;
  const waitingStatuses: readonly string[] = LEAVE_STATUS_FILTERS.waiting.statuses;
  const mineWaiting = new Set(mine.filter((row) => row.leaveRequestId && waitingStatuses.includes(row.requestStatus)).map((row) => row.leaveRequestId)).size;
  const withOthers = Math.max(0, hub.waitingCount - mineWaiting);

  return (
    <DecisionQueue actions={queue ? leaveDecisions(queue) : []}>
      <PageShell size={PEOPLE_SHELL_SIZE}>
        <PeoplePageHeader
          title="Leave"
          description={[queue ? `${mine.length} waiting on you` : null, away === 0 ? "nobody away today" : `${people(away)} away today`]
            .filter(Boolean)
            .join(", ")
            .replace(/^\w/, (c) => c.toUpperCase())}
          actions={
            <div className={PEOPLE_HEADER_ACTIONS_SLOT_CLASS}>
              <Button nativeButton={false} variant="outline" render={<Link href="/people/leave/calendar" />}>
                <CalendarDays />
                Who’s Out
              </Button>
              {hub.canManageLeave ? (
                <Button nativeButton={false} render={<Link href="/people/leave/new" />}>
                  <Plus />
                  Request leave for someone
                </Button>
              ) : null}
              <OverflowMenu
                label="Leave actions"
                items={[
                  ...(hub.canApprove ? [{ key: "approvals", label: "Leave approvals", href: "/people/leave/approvals" }] : []),
                  { key: "balances", label: "Leave balances", href: "/people/leave/balances" },
                  ...(hub.canSeeSickCases ? [{ key: "sick-cases", label: "Sick leave cases", href: "/people/leave/sick-cases" }] : []),
                ]}
              />
            </div>
          }
        />

        {view === "on-leave" ? (
          <OnLeaveNow rows={hub.awayNow} />
        ) : (
          <>
            {vacationForfeitureWarning ? (
              <PageAlert severity={vacationForfeitureWarning.isUrgent ? "critical" : "warning"} title="Your mandatory vacation cannot carry over">
                <p>{vacationForfeitureWarning.message}</p>
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                  <Link href="/me/leave/new" className="font-medium underline underline-offset-2 hover:text-foreground">
                    Request vacation leave
                  </Link>
                  <Link href="/me/leave?focus=forfeiture" className="font-medium underline underline-offset-2 hover:text-foreground">
                    Open My Leave
                  </Link>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Leave must finish on or before {formatDisplayDate(vacationForfeitureWarning.contractEndDateIso)}.</p>
              </PageAlert>
            ) : null}

            {/* Home and the quick search link here. */}
            <div id="approvals" className="flex scroll-mt-20 flex-col gap-4 empty:hidden" data-testid="leave-waiting">
              {queue ? <LeaveWaitingCards queue={queue} context={context} /> : null}
              {queue && mine.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
                  <CircleCheck className="size-5 shrink-0 text-health-on-track" aria-hidden />
                  <span>
                    <span className="font-semibold">All caught up.</span> <span className="text-muted-foreground">No leave is waiting on you.</span>
                  </span>
                </div>
              ) : null}
              {hub.canManageLeave && withOthers > 0 ? (
                <p className="text-sm text-muted-foreground">
                  {withOthers} more {withOthers === 1 ? "request is" : "requests are"} waiting on other people.{" "}
                  <Link href="/people/leave/approvals?view=all" className="font-medium text-primary hover:underline">
                    See who
                  </Link>
                </p>
              ) : null}
            </div>

            {vacationForfeitureQueue.length > 0 ? <UseOrLoseCard items={vacationForfeitureQueue} /> : null}
            <AwayCard now={hub.awayNow} next={hub.awayNext} />
            <AllRequests hub={hub} filters={filters} />
          </>
        )}
      </PageShell>
    </DecisionQueue>
  );
}
