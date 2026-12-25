import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/src/components/app/collection";
import { CalmCard } from "@/src/components/record/detail";
import { DecideButton } from "@/src/core/dashboard/decision-queue";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { formatDisplayDate } from "@/src/lib/format";
import type { ApprovalsQueue, ApprovalsQueueRow } from "@/src/modules/workflow/data/get-leave-approvals-queue";
import type { LeaveQueueContext } from "@/src/modules/workflow/data/get-leave-queue-context";

export function waiting(hours: number): string {
  if (hours < 1) return "Under an hour";
  if (hours < 24) return `${Math.floor(hours)} h`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

export function reasonLabel(row: ApprovalsQueueRow): string | null {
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

/** Overdue first, so the panel goes through them in the order they are listed. */
const inOrder = (rows: ApprovalsQueueRow[]) => [...rows.filter((row) => row.overdue), ...rows.filter((row) => !row.overdue)];

/** What DecisionQueue can take, in list order. */
export function leaveDecisions(queue: ApprovalsQueue): NeedsYouAction[] {
  return inOrder(queue.rows).filter(canDecideHere).map(toAction);
}

/** Leave waiting on the viewer: Overdue, then Waiting. Shared by Leave and Leave approvals. Needs a DecisionQueue around it. */
export function LeaveWaitingCards({ queue, context }: { queue: ApprovalsQueue; context: Map<string, LeaveQueueContext> }) {
  const overdue = queue.rows.filter((row) => row.overdue);
  const rest = queue.rows.filter((row) => !row.overdue);
  return (
    <>
      {overdue.length > 0 ? <WaitingOnMe title="Overdue" rows={overdue} context={context} hours={queue.reminderAfterHours} /> : null}
      {rest.length > 0 ? <WaitingOnMe title="Waiting" rows={rest} context={context} /> : null}
    </>
  );
}
