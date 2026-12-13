import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  getLeaveApprovalsQueue,
  type ApprovalsQueueRow,
} from "@/src/modules/workflow/data/get-leave-approvals-queue";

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

export default async function LeaveApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [viewer, params] = await Promise.all([requireAuthenticatedCapabilities(), searchParams]);
  const notices = viewer.canAny("leave.manage", "leave.approve") && (await noticesOn(await requireSessionOrganizationId()));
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

  return (
    <CollectionTemplate
      title="Leave approvals"
      description={
        queue.view === "all"
          ? "Every leave request waiting on a step, and who it is with."
          : "Leave you can approve, acknowledge or return now — assigned to you, delegated to you, or in your HR pool."
      }
      actions={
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
      }
      above={tabs}
      summary={`${queue.rows.length} waiting`}
    >
      <DataTable
        caption="Leave requests waiting on a step"
        rows={queue.rows}
        getRowId={(row) => row.key}
        rowHref={(row) => row.href}
        rowLabel={(row) => `Open ${row.requestNumber ?? (row.noticeId ? "absence notice" : "leave request")} for ${row.employeeName}`}
        url={{ basePath: "/people/leave/approvals", params: { view: queue.view === "all" ? "all" : undefined } }}
        empty={
          <EmptyState
            icon={CircleCheck}
            title="All caught up"
            description={
              queue.view === "all"
                ? "No leave is waiting on any step."
                : "Nothing is waiting on you."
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
