import { CalendarClock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import { WithdrawChangeButton } from "@/src/modules/governance/components/leave-change-section";
import { LeaveOverlapPanel } from "@/src/modules/hr/components/leave-overlap-panel";
import type { LeaveOverlap } from "@/src/modules/hr/lib/leave-overlap";
import type { LeaveChangeView } from "@/src/modules/governance/data/leave-changes";

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "secondary" | "destructive" }> = { APPLIED: { label: "Agreed", variant: "success" }, REJECTED: { label: "Not approved", variant: "destructive" }, RETURNED: { label: "Sent back", variant: "warning" }, CANCELLED: { label: "Withdrawn", variant: "secondary" } };
const span = (a: string, b: string) => `${formatDisplayDate(a)} to ${formatDisplayDate(b)}`;

/** The change waiting on this leave, with its own route and signatures. */
export function PendingLeaveChange({ leaveRequestId, change, people, mayWithdraw, overlap = null, mayOpenLeave = false }: { leaveRequestId: string; change: LeaveChangeView; people: { id: string; name: string }[]; mayWithdraw: boolean; overlap?: LeaveOverlap | null; mayOpenLeave?: boolean }) {
  return (
    <section className="space-y-4" data-testid="pending-change" aria-label={change.title}>
      <CalmCard icon={CalendarClock} title={change.title} meta={<Badge variant="warning">Waiting</Badge>}>
        <div className="space-y-3 text-sm">
          {change.newFrom && change.newTo ? <p><span className="text-muted-foreground">From</span> {span(change.from, change.to)} <span className="text-muted-foreground">to</span> <strong>{span(change.newFrom, change.newTo)}</strong> ({change.newDays} {change.newDays === 1 ? "day" : "days"})</p> : <p>{span(change.from, change.to)}</p>}
          {change.reason ? <p className="whitespace-pre-wrap text-muted-foreground">{change.reason}</p> : null}
          {overlap ? <LeaveOverlapPanel overlap={overlap} mayOpen={mayOpenLeave} /> : null}
          {change.workflow?.act ? <div className="border-t border-border pt-3"><DecisionForm act={change.workflow.act} /></div> : null}
          {mayWithdraw ? <WithdrawChangeButton leaveRequestId={leaveRequestId} /> : null}
        </div>
      </CalmCard>
      {change.workflow ? <GovernedRequestSection alsoTold="HR" workflow={change.workflow} people={people} title="Route for this change" /> : null}
    </section>
  );
}

export function PastLeaveChanges({ changes }: { changes: LeaveChangeView[] }) {
  if (!changes.length) return null;
  return (
    <CalmCard title="Earlier changes">
      <ul className="divide-y divide-border text-sm">
        {changes.map((c) => (
          <li key={c.id} className="space-y-0.5 py-2">
            <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.title}</span><Badge variant={STATUS[c.status]?.variant ?? "secondary"}>{STATUS[c.status]?.label ?? c.status}</Badge></p>
            <p className="text-muted-foreground">{c.newFrom && c.newTo ? `${span(c.from, c.to)}, changed to ${span(c.newFrom, c.newTo)}` : span(c.from, c.to)} · asked {formatDisplayDateTime(c.askedAt)}</p>
          </li>
        ))}
      </ul>
    </CalmCard>
  );
}
