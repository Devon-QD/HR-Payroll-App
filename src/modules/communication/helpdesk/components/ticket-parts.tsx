import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDisplayDateTime } from "@/src/lib/format";
import {
  PRIORITY_LABEL,
  REQUESTER_STATUS_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  type TargetProgress,
  type TicketPriority,
  type TicketStatus,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import type { ThreadEntry } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { whenLabel } from "@/src/modules/communication/inbox/components/inbox-list";

export function TicketStatusBadge({
  status,
  requester = false,
  withdrawn = false,
}: {
  status: TicketStatus;
  requester?: boolean;
  /** Closed by the requester as no longer needed. */
  withdrawn?: boolean;
}) {
  return (
    <Badge variant={STATUS_TONE[status]} data-testid="ticket-status">
      {status === "CLOSED" && withdrawn ? "Withdrawn" : requester ? REQUESTER_STATUS_LABEL[status] : STATUS_LABEL[status]}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return (
    <Badge variant={priority === "URGENT" ? "destructive" : priority === "HIGH" ? "warning" : "secondary"}>
      {PRIORITY_LABEL[priority]}
    </Badge>
  );
}

export function ConfidentialBadge() {
  return (
    <Badge variant="destructive" data-testid="ticket-confidential">
      <Lock aria-hidden />
      Restricted
    </Badge>
  );
}

const METER_TONE: Record<TargetProgress["tone"], string> = {
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

const TEXT_TONE: Record<TargetProgress["tone"], string> = {
  success: "text-success",
  warning: "text-warning-ink",
  destructive: "text-destructive",
};

/** Response-time bar: how much of the working-day target is used. */
export function TargetMeter({
  progress,
  compact = false,
  label,
}: {
  progress: TargetProgress;
  compact?: boolean;
  /** Accessible description, e.g. "Resolution target". */
  label: string;
}) {
  return (
    <div className={cn("flex items-center gap-3", compact ? "mt-2" : "")} data-testid="ticket-target">
      <div
        className={cn("relative flex-1 overflow-hidden rounded-full bg-muted", compact ? "h-1.5" : "h-2")}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
        aria-valuetext={progress.label}
      >
        <i className={cn("absolute inset-y-0 left-0 rounded-full", METER_TONE[progress.tone])} style={{ width: `${progress.percent}%` }} />
      </div>
      <span className={cn("shrink-0 text-xs font-semibold tabular-nums", TEXT_TONE[progress.tone])}>{progress.label}</span>
    </div>
  );
}

/**
 * The conversation. Requester messages on the left; desk replies say who
 * can see them; internal notes are tinted and marked "internal note · desk
 * only". Notes never reach this component for a requester (filtered on the
 * server).
 */
export function TicketThread({
  entries,
  requesterName,
  deskShort,
  viewerIsRequester,
}: {
  entries: ThreadEntry[];
  requesterName: string;
  deskShort: string;
  viewerIsRequester: boolean;
}) {
  return (
    <ol className="space-y-3" aria-label="Conversation" data-testid="ticket-thread">
      {entries.map((m) => {
        if (m.kind === "EVENT") {
          return (
            <li key={m.id} className="flex items-center gap-3 text-xs text-muted-foreground" data-kind="event">
              <span className="h-px flex-1 bg-border" aria-hidden />
              <span>
                {m.body} · <time dateTime={m.createdAt}>{whenLabel(m.createdAt)}</time>
              </span>
              <span className="h-px flex-1 bg-border" aria-hidden />
            </li>
          );
        }
        const note = m.kind === "NOTE";
        const fromDesk = m.kind === "REPLY" || note;
        const firstName = requesterName.split(" ")[0] ?? requesterName;
        const meta = note
          ? `internal note · ${deskShort} only`
          : fromDesk && !viewerIsRequester
            ? `visible to ${firstName}`
            : null;
        return (
          <li key={m.id} className="flex gap-3" data-kind={m.kind.toLowerCase()} data-testid={`thread-${m.kind.toLowerCase()}`}>
            <span
              className={cn(
                "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                fromDesk ? "bg-tint text-primary" : "bg-muted text-foreground",
              )}
              aria-hidden
            >
              {m.authorInitials}
            </span>
            <div
              className={cn(
                "min-w-0 max-w-[40rem] rounded-xl border px-3.5 py-2.5",
                note ? "border-warning/50 bg-warning-bg" : "border-border bg-card",
              )}
            >
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{m.authorName ?? "System"}</span>
                {" · "}
                <time dateTime={m.createdAt} title={formatDisplayDateTime(m.createdAt)}>
                  {whenLabel(m.createdAt)}
                </time>
                {meta ? <span className={cn(note && "font-semibold text-warning-ink")}> · {meta}</span> : null}
              </p>
              <p className="mt-1 text-sm whitespace-pre-wrap break-words text-foreground">{m.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
