import Link from "next/link";
import { CalendarPlus, UserRoundX } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { WithdrawNoticeButton } from "@/src/modules/governance/components/absence-notice-form";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import { LeaveOverlapPanel } from "@/src/modules/hr/components/leave-overlap-panel";
import type { NoticeRow, NoticeView } from "@/src/modules/governance/data/absence-notices";

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "secondary" | "destructive" }> = { PENDING: { label: "Waiting", variant: "warning" }, RECEIVED: { label: "Received", variant: "success" }, REJECTED: { label: "Not accepted", variant: "destructive" }, RETURNED: { label: "Sent back", variant: "warning" }, CANCELLED: { label: "Withdrawn", variant: "secondary" } };
export const NoticeStatus = ({ status }: { status: string }) => <Badge variant={STATUS[status]?.variant ?? "secondary"}>{STATUS[status]?.label ?? status}</Badge>;
export const noticeSpan = (n: { from: string; to: string | null }) => (n.to == null ? `From ${formatDisplayDate(n.from)}, return not known yet` : n.to === n.from ? formatDisplayDate(n.from) : `${formatDisplayDate(n.from)} to ${formatDisplayDate(n.to)}`);

export function AbsenceNoticeView({ notice }: { notice: NoticeView }) {
  return (
    <div className="max-w-3xl space-y-4">
      <CalmCard icon={UserRoundX} title={notice.employeeName} meta={<NoticeStatus status={notice.status} />}>
        <div className="space-y-3 text-sm" data-testid="absence-notice">
          <p className="font-medium">{noticeSpan(notice)}</p>
          <p>{notice.reason}</p>
          {notice.note ? <p className="whitespace-pre-wrap text-muted-foreground">{notice.note}</p> : null}
          <p className="text-xs text-muted-foreground">Sent{notice.reportedBy ? ` by ${notice.reportedBy}` : ""}, {formatDisplayDateTime(notice.reportedAt)}</p>
          {notice.overlap ? <LeaveOverlapPanel overlap={notice.overlap} mayOpen={false} /> : null}
          {notice.workflow?.act ? <div className="border-t border-border pt-3"><DecisionForm act={notice.workflow.act} /></div> : null}
          {notice.mayWithdraw ? <WithdrawNoticeButton noticeId={notice.id} /> : null}
        </div>
      </CalmCard>
      {notice.applyHref ? (
        <CalmCard icon={CalendarPlus} title="Leave still needs an application">
          <div className="space-y-3 text-sm"><p className="text-muted-foreground">This notice does not use any leave days. {notice.to ? "Apply for leave for these dates." : "Apply for leave once the last day is known."}</p><Button nativeButton={false} size="sm" render={<Link href={notice.applyHref} />}>Apply for leave</Button></div>
        </CalmCard>
      ) : null}
      {notice.workflow ? <GovernedRequestSection workflow={notice.workflow} people={notice.people} title="Who is told" /> : null}
    </div>
  );
}

/** The employee's own recent notices, on My leave. */
export function MyNotices({ notices }: { notices: NoticeRow[] }) {
  return (
    <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card text-sm">
      {notices.map((n) => <li key={n.id}><Link href={`/people/leave/absences/${n.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted/20"><span><span className="font-medium">{noticeSpan(n)}</span><span className="block text-muted-foreground">{n.reason}</span></span><NoticeStatus status={n.status} /></Link></li>)}
    </ul>
  );
}
