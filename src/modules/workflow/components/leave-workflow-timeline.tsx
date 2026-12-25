import Link from "next/link";
import { GitBranch, History, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import "@/src/components/record/record.css";
import { leaveStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import type {
  LeaveTimelineStep,
  LeaveWorkflowTimeline,
} from "@/src/modules/workflow/data/get-leave-workflow-timeline";
import type { LeaveCorrectionLinks } from "@/src/modules/workflow/lib/leave-correction-links";

/** "Corrected version of …" and "Resubmitted as …", for either engine's route. */
export function LeaveCorrectionLinksText({ links }: { links: LeaveCorrectionLinks }) {
  return (
    <>
      {links.resubmissionOf ? (
        <p className="text-sm text-muted-foreground" data-testid="leave-corrected-from">
          Corrected version of{" "}
          <Link className="text-primary underline-offset-4 hover:underline" href={`/people/leave/${links.resubmissionOf.id}`}>
            {links.resubmissionOf.requestNumber ?? "the returned request"}
          </Link>
          .
        </p>
      ) : null}
      {links.resubmittedAs ? (
        <p className="text-sm text-muted-foreground" data-testid="leave-resubmitted-as">
          Resubmitted as{" "}
          <Link className="text-primary underline-offset-4 hover:underline" href={`/people/leave/${links.resubmittedAs.id}`}>
            {links.resubmittedAs.requestNumber ?? "a corrected request"}
          </Link>
          .
        </p>
      ) : null}
    </>
  );
}

const STATUS_LABEL: Record<string, string> = {
  WAITING: "Waiting",
  PENDING: "With them now",
  APPROVED: "Approved",
  ACKNOWLEDGED: "Acknowledged",
  REJECTED: "Declined",
  RETURNED: "Returned",
  SKIPPED: "Not needed",
  CANCELLED: "Cancelled",
};

const SOURCE_LABEL: Record<string, string> = {
  PERSON_OVERRIDE: "Person override",
  POSITION_CHAIN: "Reporting line",
  DEPARTMENT_HEAD: "Department head",
  HR_FALLBACK: "HR (no one above)",
  NAMED_POSITION: "Named position",
  CAPABILITY_POOL: "HR pool",
};

const EVENT_LABEL: Record<string, string> = {
  STARTED: "Submitted",
  RESUBMITTED: "Resubmitted after correction",
  APPROVED: "Approved",
  REJECTED: "Declined",
  ACKNOWLEDGED: "Acknowledged",
  RETURNED: "Returned for correction",
  WITHDRAWN: "Withdrawn",
  CANCELLED: "Cancelled",
  COMMENTED: "Comment",
  REMINDED: "Reminder sent",
  ESCALATED: "Escalated",
  OVERRIDDEN: "Overridden",
  ASSIGNED: "Sent to an officer",
  REASSIGNED: "Moved to another officer",
  ASSIGNED_BY_HAND: "Assigned by hand",
  DECIDED: "Signed",
  HELD: "Put on hold",
  SKIPPED: "Stage passed over",
  CONSOLIDATED: "Earlier signature used",
  NOTIFIED: "Notice sent",
  REVIEW_NEEDED: "Needs review",
  COMPLETED: "Completed",
  EMPLOYEE_NOTIFIED: "Employee told",
  DELEGATED: "Passed to a delegate",
};

/** Words for a code nobody listed above: "SOME_CODE" reads "Some code". */
function eventLabel(type: string): string {
  return EVENT_LABEL[type] ?? type.charAt(0) + type.slice(1).toLowerCase().replaceAll("_", " ");
}

function formatDateTime(value: string): string {
  // Business clock (APP_TIME_ZONE), same as the rest of the leave record.
  return formatDisplayDateTime(value);
}

/** Marker tone per step status (semantic tokens only). */
function markerTone(status: string): string {
  switch (status) {
    case "APPROVED":
    case "ACKNOWLEDGED":
      return "border-success/40 bg-success-bg text-success";
    case "REJECTED":
    case "CANCELLED":
      return "border-destructive/40 bg-destructive-bg text-destructive";
    case "RETURNED":
      return "border-info/40 bg-info-bg text-info";
    case "PENDING":
      return "border-primary/40 bg-tint text-primary";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function StepRow({ step, last }: { step: LeaveTimelineStep; last: boolean }) {
  const who = step.assigneeName
    ? [step.assigneeName, step.assigneeTitle].filter(Boolean).join(" · ")
    : (step.poolLabel ?? "Not assigned yet");
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0" data-testid="workflow-step">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold tabular-nums",
            markerTone(step.status),
          )}
        >
          {step.sequence}
        </span>
        {!last ? <span className="mt-1 w-px flex-1 bg-border" aria-hidden /> : null}
      </div>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <p className="text-sm font-medium leading-snug">
              {step.label}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {step.action === "ACKNOWLEDGE" ? "acknowledges" : "approves"}
              </span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{who}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {/* Only a reason that has words: Workflow Studio's own source says nothing to a reader. */}
              {step.routeSource && SOURCE_LABEL[step.routeSource] ? (
                <Badge variant="outline">{SOURCE_LABEL[step.routeSource]}</Badge>
              ) : null}
              {step.delegatedFromName ? (
                <Badge variant="info">Delegated by {step.delegatedFromName}</Badge>
              ) : null}
              {step.escalated ? <Badge variant="warning">Escalated</Badge> : null}
              {step.isOverride ? <Badge variant="warning">Override</Badge> : null}
            </div>
            {step.decidedAt ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {step.decidedByName ? `${step.decidedByName} · ` : ""}
                {formatDateTime(step.decidedAt)}
              </p>
            ) : step.status === "PENDING" && step.since ? (
              <p className="mt-1 text-xs text-muted-foreground">Since {formatDateTime(step.since)}</p>
            ) : null}
            {step.comment ? (
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-muted-foreground">{step.comment}</p>
            ) : null}
            {step.overrideReason ? (
              <p className="mt-1 text-xs text-warning-ink">Override reason: {step.overrideReason}</p>
            ) : null}
          </div>
          <Badge variant={leaveStatusBadgeVariant(step.status)} className="shrink-0">
            {STATUS_LABEL[step.status] ?? step.status}
          </Badge>
        </div>
      </div>
    </li>
  );
}

/**
 * Route and history of a leave request (workflow engine). Shows the whole
 * route, including steps not reached yet, who each step is with and why
 * (reporting line, override, delegation, escalation), then the history.
 */
export function LeaveWorkflowTimelineSection({
  timeline,
  finalDecision,
}: {
  timeline: LeaveWorkflowTimeline;
  finalDecision?: string | null;
}) {
  const done = timeline.steps.filter((s) =>
    ["APPROVED", "ACKNOWLEDGED", "REJECTED", "RETURNED", "SKIPPED", "CANCELLED"].includes(s.status),
  ).length;

  return (
    <section aria-labelledby="leave-route-heading" className="nx-calm-card space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <GitBranch className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <h2 id="leave-route-heading" className="nx-calm-card-title">
          Route
        </h2>
        {timeline.steps.length > 0 ? (
          <p className="ml-auto text-xs text-muted-foreground">
            {done}/{timeline.steps.length} complete
          </p>
        ) : null}
      </div>

      <LeaveCorrectionLinksText links={timeline} />

      {timeline.steps.length === 0 ? (
        <p className="text-sm text-muted-foreground">No acknowledgement or approval steps on this request.</p>
      ) : (
        <ol aria-label="Approval route" data-testid="workflow-route">
          {timeline.steps.map((step, index) => (
            <StepRow key={step.sequence} step={step} last={index === timeline.steps.length - 1} />
          ))}
        </ol>
      )}

      {finalDecision ? <p className="text-xs text-muted-foreground">{finalDecision}</p> : null}

      {timeline.events.length > 0 ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <History className="size-3.5" aria-hidden />
            History
          </p>
          <ul className="space-y-1.5" data-testid="workflow-history">
            {timeline.events.map((event) => (
              <li key={event.id} className="text-sm">
                <span className="font-medium">{eventLabel(event.type)}</span>
                <span className="text-muted-foreground">
                  {event.actorName ? ` · ${event.actorName}` : ""}
                  {event.onBehalfOfName ? ` for ${event.onBehalfOfName}` : ""}
                  {` · ${formatDateTime(event.at)}`}
                </span>
                {event.comment ? (
                  <span className="block whitespace-pre-wrap text-muted-foreground">“{event.comment}”</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {timeline.comparison ? (
        <div className="flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <div>
            <p>
              {timeline.mode === "SHADOW" ? "Workflow engine (shadow): " : "Workflow engine: "}
              {timeline.comparison.agrees
                ? "its route matches the current leave routing."
                : timeline.comparison.explained
                  ? "its route differs for a known reason."
                  : "its route differs from the current leave routing — see the agreement report."}
            </p>
            {timeline.comparison.differences.length > 0 ? (
              <ul className="mt-1 list-disc pl-4">
                {timeline.comparison.differences.map((d) => (
                  <li key={`${d.sequence}-${d.code}`}>
                    Step {d.sequence}: {d.code.toLowerCase().replaceAll("_", " ")} — {d.detail}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
