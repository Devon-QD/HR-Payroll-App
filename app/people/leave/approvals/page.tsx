import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { EmptyState } from "@/src/components/app/states/states";
import { DecideButton, DecisionQueue } from "@/src/core/dashboard/decision-queue";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";
import { CalmCard } from "@/src/components/record/detail";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  getLeaveApprovalsQueue,
  type ApprovalsQueueRow,
} from "@/src/modules/workflow/data/get-leave-approvals-queue";

import { getLeaveQueueContext, type LeaveQueueContext } from "@/src/modules/workflow/data/get-leave-queue-context";

export const metadata: Metadata = {
  title: "Leave approvals",
};

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  PERSON_OVERRIDE: "Person override",
  DEPARTMENT_HEAD: "Department head",
  HR_FALLBACK: "HR fallback",
};

function waiting(hours: number): string {
  if (hours < 1) return "Under an hour";
  if (hours < 24) return `${Math.floor(hours)} h`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

function reasonLabel(row: ApprovalsQueueRow): string | null {
  // Delegated at routing time (step names the delegate) or acting now as a
  // delegate / alternate for the approver.
  if (row.delegatedFromName) return `For ${row.delegatedFromName}`;
  if (row.reason === "delegated") return "Delegated";
  if (row.reason === "pool") return "HR pool";
  return null;
}

/** A stage of the request itself that this person signs, so the side panel can take it. */
function canDecideHere(row: ApprovalsQueueRow): boolean {
  return Boolean(row.leaveRequestId && row.governed && !row.governed.held && !row.governed.change && row.reason);
}

const decisionId = (row: ApprovalsQueueRow) => `leave-${row.leaveRequestId}`;

function dates(start: string, end: string | null): string {
  if (!end) return `${formatDisplayDate(start)}, last day not known yet`;
  const [first, last] = [formatDisplayDate(start), formatDisplayDate(end)];
  return first === last ? first : `${first} to ${last}`;
}

const days = (quantity: string) => `${Number(quantity)} day${Number(quantity) === 1 ? "" : "s"}`;

function toAction(row: ApprovalsQueueRow): NeedsYouAction {
  return {
    id: decisionId(row),
    title: `${row.employeeName}'s leave`,
    reason: `${row.leaveTypeName} · waiting ${waiting(row.waitingHours).toLowerCase()}`,
    href: row.href,
    urgency: row.overdue ? "high" : "medium",
    category: "leave",
    actionLabel: "Decide",
    personName: row.employeeName,
  };
}

function WaitingOnMe({ title, rows, context, hours }: { title: string; rows: ApprovalsQueueRow[]; context: Map<string, LeaveQueueContext>; hours?: number }) {
  const of = (row: ApprovalsQueueRow) => (row.leaveRequestId ? context.get(row.leaveRequestId) : undefined);
  return (
    <CalmCard title={`${title} (${rows.length})`} meta={hours ? <span className="text-xs text-muted-foreground">Waiting longer than {hours} hours</span> : undefined}>
      <DataTable
        caption={title}
        rows={rows}
        getRowId={(row) => row.key}
        rowHref={(row) => row.href}
        rowLabel={(row) => `Open ${row.requestNumber ?? (row.noticeId ? "absence notice" : "leave request")} for ${row.employeeName}`}
        fixedLayout
        columns={[
          {
            id: "employee",
            header: "Person",
            card: "title",
            headerClassName: "w-[24%]",
            cell: (row) => (
              <div className="min-w-0">
                <p className="font-medium">{row.employeeName}</p>
                <p className="text-xs text-muted-foreground">
                  {row.noticeId ? row.leaveTypeName : `${row.leaveTypeName}${row.requestNumber ? ` · ${row.requestNumber}` : ""}`}
                </p>
                <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
                  {reasonLabel(row) ? <Badge variant="info">{reasonLabel(row)}</Badge> : null}
                  {row.governed?.held ? <Badge variant="warning">On hold</Badge> : null}
                  {row.governed?.capacityLabel ? <Badge variant="outline">{row.governed.capacityLabel}</Badge> : null}
                  {row.escalated ? <Badge variant="warning">Escalated</Badge> : null}
                </div>
              </div>
            ),
          },
          {
            id: "dates",
            header: "Dates",
            headerClassName: "w-[20%]",
            cell: (row) => (
              <div>
                <p>{dates(row.startDate, row.endDate)}</p>
                {row.quantity != null ? <p className="text-xs text-muted-foreground">{days(row.quantity)}</p> : null}
              </div>
            ),
          },
          {
            id: "balance",
            header: "Balance",
            hideBelow: "lg",
            headerClassName: "w-[13%]",
            cell: (row) => {
              const facts = of(row);
              if (!facts) return <span className="text-muted-foreground">On the request</span>;
              const { balance } = facts;
              return balance ? (
                <span className="tabular-nums">
                  {balance.before} <span aria-hidden>→</span>
                  <span className="sr-only">now, then</span> {balance.after} {balance.unit}
                </span>
              ) : (
                <span className="text-muted-foreground">Not tracked</span>
              );
            },
          },
          {
            id: "away",
            header: "Also away",
            hideBelow: "lg",
            cell: (row) => {
              const others = of(row)?.alsoAway;
              if (!others) return <span className="text-muted-foreground">On the request</span>;
              if (others.length === 0) return <span className="text-muted-foreground">Nobody</span>;
              return (
                <span className="text-destructive">
                  {others[0]!.name}, {dates(others[0]!.startDate, others[0]!.endDate)}
                  {others.length > 1 ? ` and ${others.length - 1} more` : ""}
                </span>
              );
            },
          },
          {
            id: "waiting",
            header: "Waiting",
            headerClassName: "w-[16%]",
            cell: (row) => (
              <div>
                <p className={row.overdue ? "font-medium text-destructive" : undefined}>{waiting(row.waitingHours)}</p>
                <p className="text-xs text-muted-foreground">{row.stepLabel}</p>
              </div>
            ),
          },
          {
            id: "decide",
            header: <span className="sr-only">Decide</span>,
            label: "",
            align: "end",
            interactive: true,
            headerClassName: "w-24",
            cell: (row) =>
              canDecideHere(row) ? (
                <DecideButton id={decisionId(row)} name={row.employeeName} />
              ) : (
                <Button nativeButton={false} variant="outline" size="sm" className="max-md:h-10" render={<Link href={row.href} aria-label={`Open: ${row.employeeName}`} />}>
                  Open
                </Button>
              ),
          },
        ]}
      />
    </CalmCard>
  );
}

export default async function LeaveApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [viewer, params] = await Promise.all([requireAuthenticatedCapabilities(), searchParams]);
  const organizationId = await requireSessionOrganizationId();
  const notices = viewer.canAny("leave.manage", "leave.approve") && (await noticesOn(organizationId));
  const queue = await getLeaveApprovalsQueue(params.view === "all" ? "all" : "mine");

  const tabs = (
    <nav aria-label="Approval views" className="flex flex-wrap items-center gap-2">
      <Button
        nativeButton={false}
        size="sm"
        variant={queue.view === "mine" ? "default" : "outline"}
        render={<Link href="/people/leave/approvals" aria-current={queue.view === "mine" ? "page" : undefined} />}
      >
        Waiting on me
        <Badge variant={queue.view === "mine" ? "secondary" : "outline"}>{queue.counts.mine}</Badge>
      </Button>
      {queue.canSeeAll ? (
        <Button
          nativeButton={false}
          size="sm"
          variant={queue.view === "all" ? "default" : "outline"}
          render={
            <Link href="/people/leave/approvals?view=all" aria-current={queue.view === "all" ? "page" : undefined} />
          }
        >
          All waiting
          {queue.counts.all != null ? <Badge variant="secondary">{queue.counts.all}</Badge> : null}
        </Button>
      ) : null}
      {queue.counts.overdue > 0 ? (
        <span className="text-xs text-warning-ink">
          {queue.counts.overdue} waiting longer than {queue.reminderAfterHours} h
        </span>
      ) : null}
    </nav>
  );

  const actions = (
        <div className="flex flex-wrap items-center gap-2">
          {notices ? (
            <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/people/leave/absences" />}>
              Absence notices
            </Button>
          ) : null}
          <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/people/leave" />}>
            All leave
          </Button>
        </div>
  );

  if (queue.view === "mine") {
    const context = await getLeaveQueueContext(organizationId, queue.rows.flatMap((row) => row.leaveRequestId ?? []));
    const overdue = queue.rows.filter((row) => row.overdue);
    const rest = queue.rows.filter((row) => !row.overdue);
    return (
      <DecisionQueue actions={[...overdue, ...rest].filter(canDecideHere).map(toAction)}>
        <PageShell size="lg">
          <PageHeader title="Leave approvals" description="Leave waiting on you. The ones waiting longest come first." actions={actions} />
          {tabs}
          <div className="flex flex-col gap-4" data-testid="leave-approvals-mine">
            {overdue.length > 0 ? <WaitingOnMe title="Overdue" rows={overdue} context={context} hours={queue.reminderAfterHours} /> : null}
            {rest.length > 0 ? <WaitingOnMe title="Waiting" rows={rest} context={context} /> : null}
            {queue.rows.length === 0 ? <EmptyState icon={CircleCheck} title="All caught up" description="Nothing is waiting on you." /> : null}
          </div>
        </PageShell>
      </DecisionQueue>
    );
  }

  return (
    <CollectionTemplate
      title="Leave approvals"
      description={
        "Every leave request waiting on a step, and who it is with."
      }
      actions={actions}
      above={tabs}
      summary={`${queue.rows.length} waiting`}
    >
      <DataTable
        caption="Leave requests waiting on a step"
        rows={queue.rows}
        getRowId={(row) => row.key}
        rowHref={(row) => row.href}
        rowLabel={(row) => `Open ${row.requestNumber ?? (row.noticeId ? "absence notice" : "leave request")} for ${row.employeeName}`}
        url={{ basePath: "/people/leave/approvals", params: { view: "all" } }}
        empty={
          <EmptyState
            icon={CircleCheck}
            title="All caught up"
            description={
              "No leave is waiting on any step."
            }
          />
        }
        columns={[
          {
            id: "employee",
            header: "Employee",
            card: "title",
            cell: (row) => (
              <div className="min-w-0">
                <p className="font-medium">{row.employeeName}</p>
                <p className="text-xs text-muted-foreground">
                  {row.noticeId ? row.leaveTypeName : `${row.requestNumber ?? "—"} · ${row.leaveTypeName}`}
                </p>
              </div>
            ),
          },
          {
            id: "dates",
            header: "Dates",
            nowrap: true,
            cell: (row) => (
              <div>
                <p>
                  {formatDisplayDate(row.startDate)} – {row.endDate ? formatDisplayDate(row.endDate) : "not known yet"}
                </p>
                {row.quantity != null ? (
                  <p className="text-xs text-muted-foreground">
                    {Number(row.quantity)} day{Number(row.quantity) === 1 ? "" : "s"}
                  </p>
                ) : null}
              </div>
            ),
          },
          {
            id: "step",
            header: "Step",
            hideBelow: "md",
            cell: (row) => (
              <div>
                <p>{row.stepLabel}</p>
                <p className="text-xs text-muted-foreground">
                  {row.governed
                    ? row.governed.actionLabel
                    : `Step ${row.sequence} · ${row.action === "ACKNOWLEDGE" ? "acknowledge" : "approve"}`}
                </p>
              </div>
            ),
          },
          {
            id: "with",
            header: "With",
            cell: (row) => (
              <div className="space-y-1">
                <p>{row.withName}</p>
                <div className="flex flex-wrap gap-1">
                  {reasonLabel(row) ? <Badge variant="info">{reasonLabel(row)}</Badge> : null}
                  {row.governed?.held ? <Badge variant="warning">On hold</Badge> : null}
                  {row.governed?.capacityLabel ? <Badge variant="outline">{row.governed.capacityLabel}</Badge> : null}
                  {row.escalated ? <Badge variant="warning">Escalated</Badge> : null}
                  {row.routeSource && SOURCE_LABEL[row.routeSource] ? (
                    <Badge variant="outline">{SOURCE_LABEL[row.routeSource]}</Badge>
                  ) : null}
                </div>
                {row.governed?.why ? <p className="text-xs text-muted-foreground">{row.governed.why}</p> : null}
              </div>
            ),
          },
          {
            id: "waiting",
            header: "Waiting",
            align: "end",
            nowrap: true,
            card: "badges",
            cell: (row) => (
              <Badge variant={row.overdue ? "warning" : "secondary"}>{waiting(row.waitingHours)}</Badge>
            ),
          },
        ]}
      />
    </CollectionTemplate>
  );
}
