import Link from "next/link";
import type { ReactNode } from "react";
import { CircleCheck, ClipboardList, Plus, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  hubMetricColumns,
} from "@/src/components/layout/hub-ui";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { leaveStatusBadgeVariant } from "@/src/config/ui-colors";
import { leaveStatusLabel } from "@/src/modules/hr/lib/leave-status-label";
import type { LeaveWorkspaceData } from "@/src/modules/hr/data/get-leave-requests";
import type { VacationForfeitureWarning } from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import type { VacationForfeitureQueueItem } from "@/src/modules/hr/data/get-vacation-forfeiture-queue";
import { LeaveRequestDeleteAction } from "@/src/modules/hr/components/leave-request-delete-action";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { buildLeaveBalancesUrl } from "@/src/modules/hr/lib/leave-balances-url";
import {
  PEOPLE_HEADER_ACTIONS_SLOT_CLASS,
  PEOPLE_SHELL_SIZE,
} from "@/src/modules/hr/lib/people-shell";
import { formatDisplayDate } from "@/src/lib/format";
import {
  DataTable,
  DensityToggle,
  Pagination,
  type DataTableColumn,
} from "@/src/components/app/collection";
import {
  paginateRows,
  parsePageParam,
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";

function formatDate(value: string): string {
  return formatDisplayDate(value);
}

function formatQuantity(value: string): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

type LeaveRequestRow = LeaveWorkspaceData["allRequests"][number];

const ALL_REQUESTS_PAGE_SIZE = 50;

const REQUEST_SORT_ACCESSORS: Record<
  string,
  (request: LeaveRequestRow) => string | number
> = {
  employee: (request) => request.employeeName,
  type: (request) => request.leaveTypeName,
  status: (request) => request.status,
  start: (request) => request.startDate,
  days: (request) => Number(request.requestedQuantity),
};

function requestLabelOf(request: LeaveRequestRow): string {
  return request.requestNumber
    ? `${request.requestNumber} · ${request.leaveTypeName}`
    : `${request.employeeName} · ${request.leaveTypeName}`;
}

function requestColumns({
  showEmployee,
  canDelete,
  sortable,
}: {
  showEmployee: boolean;
  canDelete: boolean;
  sortable: boolean;
}): DataTableColumn<LeaveRequestRow>[] {
  const columns: DataTableColumn<LeaveRequestRow>[] = [
    {
      id: "request",
      header: "Request",
      sortKey: sortable ? "type" : undefined,
      cell: (request) => (
        <>
          <p className="font-medium">{request.leaveTypeName}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {request.requestNumber ?? "Leave request"}
          </p>
        </>
      ),
    },
  ];
  if (showEmployee) {
    columns.push({
      id: "employee",
      header: "Employee",
      sortKey: sortable ? "employee" : undefined,
      card: "subtitle",
      cell: (request) => request.employeeName,
    });
  }
  columns.push(
    {
      id: "status",
      header: "Status",
      sortKey: sortable ? "status" : undefined,
      card: "badges",
      cell: (request) => (
        <Badge variant={leaveStatusBadgeVariant(request.status)}>
          {leaveStatusLabel(request.status, request.leaveTypeCategory)}
        </Badge>
      ),
    },
    {
      id: "dates",
      header: "Dates",
      sortKey: sortable ? "start" : undefined,
      defaultOrder: "desc",
      nowrap: true,
      cell: (request) => (
        <>
          {formatDate(request.startDate)} – {formatDate(request.endDate)}
        </>
      ),
    },
    {
      id: "days",
      header: "Days",
      sortKey: sortable ? "days" : undefined,
      defaultOrder: "desc",
      align: "end",
      cellClassName: "tabular-nums font-medium",
      cell: (request) => formatQuantity(request.requestedQuantity),
    },
  );
  if (canDelete) {
    columns.push({
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      label: "Actions",
      interactive: true,
      align: "end",
      card: "hidden",
      cell: (request) => (
        <div className="flex justify-end">
          <LeaveRequestDeleteAction
            leaveRequestId={request.id}
            requestLabel={requestLabelOf(request)}
            redirectOnSuccess={false}
            menuLabel={`Actions for ${requestLabelOf(request)}`}
            testId={`leave-request-row-${request.id}`}
            leadingItems={[
              {
                key: "open",
                label: "Open request",
                href: `/people/leave/${request.id}`,
              },
            ]}
          />
        </div>
      ),
    });
  }
  return columns;
}

function RequestList({
  title,
  description,
  emptyMessage,
  emptyAction,
  requests,
  showEmployee = false,
  anchorId,
  canDelete = false,
  listUrl,
  paged = false,
}: {
  title: string;
  description?: string;
  emptyMessage: string;
  /** The next step under the empty message (for example a link to add one). */
  emptyAction?: ReactNode;
  requests: LeaveWorkspaceData["allRequests"];
  showEmployee?: boolean;
  anchorId?: string;
  canDelete?: boolean;
  /** Current `/people/leave` URL state (sort / page / `?from=`). */
  listUrl: ListUrlState;
  /** Sortable headers + in-page paging (the long "all requests" list). */
  paged?: boolean;
}) {
  const sortField =
    paged && typeof listUrl.params.sort === "string" &&
    listUrl.params.sort in REQUEST_SORT_ACCESSORS
      ? listUrl.params.sort
      : undefined;
  const sortOrder = parseSortOrder(listUrl.params.order, "asc");
  const sorted = sortField
    ? sortRows(requests, REQUEST_SORT_ACCESSORS[sortField], sortOrder)
    : [...requests];
  const pageData = paged
    ? paginateRows(sorted, parsePageParam(listUrl.params.page), ALL_REQUESTS_PAGE_SIZE)
    : { rows: sorted, page: 1, totalPages: 1, total: sorted.length };

  return (
    <section id={anchorId} className="space-y-3">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="size-4 text-muted-foreground" />
            <SectionHeading>{title}</SectionHeading>
          </div>

          {description ? (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {paged && requests.length > 0 ? <DensityToggle /> : null}
      </div>

      <DataTable
        caption={title}
        rows={pageData.rows}
        getRowId={(request) => request.id}
        rowHref={(request) => `/people/leave/${request.id}`}
        rowLabel={(request) => `Open ${requestLabelOf(request)}`}
        url={listUrl}
        sort={paged ? { field: sortField, order: sortOrder } : undefined}
        columns={requestColumns({ showEmployee, canDelete, sortable: paged })}
        empty={<HubEmptyState message={emptyMessage} action={emptyAction} />}
      />

      {paged && pageData.totalPages > 1 ? (
        <Pagination
          url={listUrl}
          page={pageData.page}
          totalPages={pageData.totalPages}
          total={pageData.total}
          pageSize={ALL_REQUESTS_PAGE_SIZE}
          itemLabel="request"
        />
      ) : null}
    </section>
  );
}

function CurrentlyOnLeaveToggle({
  count,
  selected,
}: {
  count: number;
  selected: boolean;
}) {
  const labelText =
    count === 1
      ? "1 person currently on leave"
      : `${count} people currently on leave`;

  return (
    <div className="border-b border-border pb-5">
      <Button
        nativeButton={false}
        variant={selected ? "secondary" : "outline"}
        size="sm"
        aria-pressed={selected}
        render={
          <Link
            href={selected ? "/people/leave" : "/people/leave?view=on-leave"}
            scroll={false}
          />
        }
      >
        <Users />
        {labelText}
      </Button>
    </div>
  );
}

function CurrentlyOnLeaveRoster({
  entries,
}: {
  entries: LeaveWorkspaceData["currentlyOnLeave"];
}) {
  return (
    <section>
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-muted-foreground" />
          <SectionHeading>Currently on leave</SectionHeading>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Approved leave overlapping today.
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No one is currently on leave.
        </p>
      ) : (
        <DataTable
          caption="Currently on leave"
          rows={entries}
          getRowId={(entry) => entry.id}
          rowHref={(entry) => `/people/leave/${entry.id}`}
          rowLabel={(entry) => `Open ${entry.employeeName} · ${entry.leaveTypeName}`}
          url={{ basePath: "/people/leave", params: { view: "on-leave" } }}
          columns={[
            {
              id: "employee",
              header: "Employee",
              cell: (entry) => (
                <div
                  className="border-l-[3px] pl-3"
                  style={{ borderLeftColor: entry.leaveTypeColour }}
                >
                  <p className="font-medium">{entry.employeeName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {entry.employeeNumber}
                  </p>
                </div>
              ),
            },
            {
              id: "type",
              header: "Leave type",
              cell: (entry) => entry.leaveTypeName,
            },
            {
              id: "dates",
              header: "Dates",
              nowrap: true,
              cell: (entry) => (
                <>
                  {formatDate(entry.startDate)} – {formatDate(entry.endDate)}
                </>
              ),
            },
          ]}
        />
      )}
    </section>
  );
}

export function LeaveWorkspace({
  data,
  view = "default",
  vacationForfeitureWarning = null,
  vacationForfeitureQueue = [],
  listParams = {},
}: {
  data: LeaveWorkspaceData;
  view?: "default" | "on-leave";
  /** Sort / page params for the "all requests" table. */
  listParams?: { sort?: string; order?: string; page?: string };
  vacationForfeitureWarning?: VacationForfeitureWarning | null;
  vacationForfeitureQueue?: VacationForfeitureQueueItem[];
}) {
  const isOnLeaveView = view === "on-leave";
  const pageDescription = isOnLeaveView
    ? "People with approved leave overlapping today"
    : data.canManageLeave
      ? "Manage organization leave: queues, people currently out, and all employee requests."
      : data.canApprove
        ? "Review team approvals and browse all employee leave requests."
        : "Browse and manage leave requests across the organization.";

  const showHrQueues = data.canManageLeave;
  const showManagerQueue = data.canApprove && !showHrQueues;
  const showAssignedWhileHr =
    showHrQueues && data.pendingMyApprovals.length > 0;
  const attentionCount = showHrQueues
    ? data.stats.pendingHrConfirmationCount
    : data.stats.pendingMyApprovalCount;
  const attentionHref = showHrQueues
    ? "/people/leave#hr-queue"
    : "/people/leave#approvals";
  const attentionLabel = showHrQueues
    ? "Needs HR confirmation"
    : "Awaiting my approval";
  const showAttentionStat = data.canApprove || data.canManageLeave;
  const statColumns = showAttentionStat ? 4 : 3;
  const listUrl: ListUrlState = {
    basePath: "/people/leave",
    params: {
      sort: listParams.sort,
      order: listParams.order,
      page: listParams.page,
    },
  };

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
      <PeoplePageHeader
        title="Leave"
        description={pageDescription}
        actions={
          <div className={PEOPLE_HEADER_ACTIONS_SLOT_CLASS}>
            {data.canManageLeave ? (
              <Button
                nativeButton={false}
                render={<Link href="/people/leave/new" />}
              >
                <Plus />
                Request leave for employee
              </Button>
            ) : null}
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/people/leave/approvals" />}
            >
              Approvals queue
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/people/leave/calendar" />}
            >
              Who’s Out
            </Button>
            <OverflowMenu
              label="Leave actions"
              items={[
                {
                  key: "calendar",
                  label: "Who’s Out calendar",
                  href: "/people/leave/calendar",
                },
                {
                  key: "balances",
                  label: "Leave balances",
                  href: "/people/leave/balances",
                },
                ...(data.canSeeSickCases
                  ? [{ key: "sick-cases", label: "Sick leave cases", href: "/people/leave/sick-cases" }]
                  : []),
              ]}
            />
          </div>
        }
      />

      {vacationForfeitureWarning && !isOnLeaveView ? (
        <PageAlert
          severity={vacationForfeitureWarning.isUrgent ? "critical" : "warning"}
          title="Mandatory vacation cannot roll over"
        >
          <p>{vacationForfeitureWarning.message}</p>
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            <Link
              href="/me/leave/new"
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Request vacation leave
            </Link>
            <Link
              href="/me/leave?focus=forfeiture"
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Open My Leave
            </Link>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Leave must finish on or before{" "}
            {vacationForfeitureWarning.contractEndDateIso}.
          </p>
        </PageAlert>
      ) : null}

      <CurrentlyOnLeaveToggle
        count={data.stats.currentlyOnLeaveCount}
        selected={isOnLeaveView}
      />

      {isOnLeaveView ? (
        <CurrentlyOnLeaveRoster entries={data.currentlyOnLeave} />
      ) : (
        <>
          <HubMetricGrid columns={hubMetricColumns(statColumns)}>
            <HubMetricTile
              label="Days taken (organization)"
              value={formatQuantity(data.stats.daysTaken)}
              icon={ClipboardList}
            />
            <HubMetricTile
              label="Pending requests (organization)"
              value={data.stats.pendingRequestsCount}
              icon={ClipboardList}
              emphasize
            />
            <HubMetricTile
              label="Approved YTD (organization)"
              value={formatQuantity(data.stats.approvedYtdDays)}
              icon={ClipboardList}
            />
            {showAttentionStat ? (
              <HubMetricTile
                href={attentionHref}
                label={attentionLabel}
                value={attentionCount}
                icon={Users}
                emphasize
              />
            ) : null}
          </HubMetricGrid>

          {showHrQueues ? (
            <>
              {vacationForfeitureQueue.length > 0 ? (
                <section id="vacation-forfeiture">
                  <div className="mb-4">
                    <div className="flex items-center gap-2">
                      <Users className="size-4 text-muted-foreground" />
                      <SectionHeading>Vacation use-or-lose</SectionHeading>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Current contracts ending within 30 days with unused
                      vacation that cannot roll over.
                    </p>
                  </div>

                  <div className="divide-y divide-border/70">
                    {vacationForfeitureQueue.map((item) => (
                      <div
                        key={item.contractId}
                        className="grid gap-3 py-4 lg:grid-cols-[1fr_8rem_8rem_auto]"
                      >
                        <div>
                          <p className="font-medium">{item.employeeName}</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {item.employeeNumber}
                            {item.contractNumber
                              ? ` · ${item.contractNumber}`
                              : ""}
                            {" · "}
                            {item.jobTitle}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">
                            Days left
                          </p>
                          <p className="mt-1 text-sm font-medium tabular-nums">
                            {item.daysUntilEnd < 0
                              ? "Ended"
                              : item.daysUntilEnd}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">
                            Available VAC
                          </p>
                          <p className="mt-1 text-sm font-medium tabular-nums">
                            {formatQuantity(String(item.availableDays))}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 md:justify-end">
                          <Badge
                            variant={item.isUrgent ? "destructive" : "outline"}
                          >
                            Ends {formatDate(item.contractEndDateIso)}
                          </Badge>
                          <Button
                            nativeButton={false}
                            variant="outline"
                            size="sm"
                            render={
                              <Link
                                href={buildLeaveBalancesUrl({
                                  employeeId: item.employeeId,
                                  focus: "forfeiture",
                                })}
                              />
                            }
                          >
                            Review balances
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {data.pendingHrConfirmations.length > 0 ? (
                <RequestList
                  anchorId="hr-queue"
                  title="Needs HR confirmation"
                  description="Manager-approved leave that needs HR acknowledgement before it is final."
                  emptyMessage="No leave requests are waiting for HR confirmation."
                  requests={data.pendingHrConfirmations}
                  showEmployee
                  canDelete={data.canManageLeave}
                  listUrl={listUrl}
                />
              ) : null}

              {data.pendingManagerApprovals.length > 0 ? (
                <RequestList
                  anchorId="manager-queue"
                  title="Awaiting manager approval"
                  description="Submitted leave still with the employee’s manager (from reporting lines)."
                  emptyMessage="No leave requests are waiting for a manager decision."
                  requests={data.pendingManagerApprovals}
                  showEmployee
                  canDelete={data.canManageLeave}
                  listUrl={listUrl}
                />
              ) : null}

              {showAssignedWhileHr ? (
                <RequestList
                  anchorId="approvals"
                  title="Assigned to me"
                  description="Leave where you are the reporting-line approver."
                  emptyMessage="No leave requests are assigned to you."
                  requests={data.pendingMyApprovals}
                  showEmployee
                  canDelete={data.canManageLeave}
                  listUrl={listUrl}
                />
              ) : null}
            </>
          ) : null}

          {showManagerQueue ? (
            <>
              {data.pendingMyAcknowledgements.length > 0 ? (
                <RequestList
                  anchorId="acknowledgements"
                  title="Awaiting my acknowledgement"
                  description="Leave in your reporting line that needs acknowledgement before final approval."
                  emptyMessage="No leave requests are waiting for your acknowledgement."
                  requests={data.pendingMyAcknowledgements}
                  showEmployee
                  canDelete={data.canManageLeave}
                  listUrl={listUrl}
                />
              ) : null}

              {data.pendingMyApprovals.length > 0 ? (
                <RequestList
                  anchorId="approvals"
                  title="Awaiting my approval"
                  description="Leave requests from your team that need your decision."
                  emptyMessage="No leave requests are waiting for your approval."
                  requests={data.pendingMyApprovals}
                  showEmployee
                  canDelete={data.canManageLeave}
                  listUrl={listUrl}
                />
              ) : null}
            </>
          ) : null}

          {showHrQueues && data.pendingMyAcknowledgements.length > 0 ? (
            <RequestList
              anchorId="acknowledgements"
              title="Awaiting my acknowledgement"
              description="Leave in your reporting line that needs acknowledgement before final approval."
              emptyMessage="No leave requests are waiting for your acknowledgement."
              requests={data.pendingMyAcknowledgements}
              showEmployee
              canDelete={data.canManageLeave}
              listUrl={listUrl}
            />
          ) : null}

          {(showHrQueues || showManagerQueue) &&
          data.pendingHrConfirmations.length === 0 &&
          data.pendingManagerApprovals.length === 0 &&
          data.pendingMyApprovals.length === 0 &&
          data.pendingMyAcknowledgements.length === 0 ? (
            // One calm line instead of a stack of empty boxes.
            <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
              <CircleCheck className="size-5 text-health-on-track" aria-hidden />
              <span>
                <span className="font-semibold">All caught up.</span>{" "}
                <span className="text-muted-foreground">
                  No leave is waiting for approval or confirmation.
                </span>
              </span>
            </div>
          ) : null}

          <RequestList
            title="All leave requests"
            description="Every employee leave request in the organization, including your own."
            emptyMessage={
              data.canManageLeave
                ? "No leave requests yet. Add one for an employee with Request leave for employee."
                : "No leave requests have been submitted yet."
            }
            emptyAction={
              data.canManageLeave ? (
                <Button nativeButton={false} render={<Link href="/people/leave/new" />}>
                  <Plus />
                  Request leave for employee
                </Button>
              ) : undefined
            }
            requests={data.allRequests}
            showEmployee
            canDelete={data.canManageLeave}
            listUrl={listUrl}
            paged
          />
        </>
      )}
    </PageShell>
  );
}
