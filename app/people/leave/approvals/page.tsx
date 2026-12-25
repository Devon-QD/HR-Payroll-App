import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { EmptyState } from "@/src/components/app/states/states";
import { DecisionQueue } from "@/src/core/dashboard/decision-queue";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { LeaveWaitingCards, leaveDecisions, reasonLabel, waiting } from "@/src/modules/workflow/components/leave-waiting-cards";
import { getLeaveApprovalsQueue } from "@/src/modules/workflow/data/get-leave-approvals-queue";

import { getLeaveQueueContext } from "@/src/modules/workflow/data/get-leave-queue-context";

export const metadata: Metadata = {
  title: "Leave approvals",
};

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  PERSON_OVERRIDE: "Person override",
  DEPARTMENT_HEAD: "Department head",
  HR_FALLBACK: "HR fallback",
};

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
    return (
      <DecisionQueue actions={leaveDecisions(queue)}>
        <PageShell size="lg">
          <PageHeader title="Leave approvals" description="Leave waiting on you. The ones waiting longest come first." actions={actions} />
          {tabs}
          <div className="flex flex-col gap-4" data-testid="leave-approvals-mine">
            <LeaveWaitingCards queue={queue} context={context} />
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
