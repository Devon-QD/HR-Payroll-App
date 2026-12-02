import Link from "next/link";

import { cn } from "@/lib/utils";
import { EmployeeEmploymentSpanGraph } from "@/src/modules/hr/components/employee-employment-span-graph";
import type { EmployeeTimelineEvent } from "@/src/modules/hr/data/get-employee-timeline";
import {
  filterTimelineActivityEvents,
  type EmploymentSpanInput,
} from "@/src/modules/hr/lib/employee-employment-span";

const RECENT_ACTIVITY_LIMIT = 3;

const KIND_LABEL: Record<EmployeeTimelineEvent["kind"], string> = {
  hire: "Hire",
  contract: "Contract",
  leave: "Leave",
  asset: "Asset",
  lifecycle: "Lifecycle",
  correspondence: "Document",
  training: "Training",
  qualification: "Qualification",
  appraisal: "Appraisal",
  termination: "Exit",
};

export function EmployeeTimelinePanel({
  events,
  employment,
  quickActions,
  stickyActions = false,
  limit = RECENT_ACTIVITY_LIMIT,
}: {
  events: EmployeeTimelineEvent[];
  employment: EmploymentSpanInput;
  quickActions?: React.ReactNode;
  /** Keep heading + quick actions visible while scrolling the timeline. */
  stickyActions?: boolean;
  /** Activity rows to show; `null` shows every event (History tab). */
  limit?: number | null;
}) {
  const visibleEvents = filterTimelineActivityEvents(events);
  const hasSpan =
    Boolean(employment.hireDate) || Boolean(employment.contractStartDate);

  return (
    <section className="nx-calm-card">
      <div
        className={cn(
          "mb-4 flex flex-wrap items-end justify-between gap-3",
          stickyActions &&
            "sticky top-14 z-10 -mx-1 border-b border-border/50 bg-card/85 px-1 py-2.5 backdrop-blur supports-backdrop-filter:bg-card/75",
        )}
      >
        <div>
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Timeline
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Employment span with leave, probation, and contract milestones.
          </p>
        </div>
        {quickActions}
      </div>

      {hasSpan ? (
        <EmployeeEmploymentSpanGraph span={employment} />
      ) : (
        <p className="text-sm text-muted-foreground">
          No hire or contract start date is recorded yet.
        </p>
      )}

      {visibleEvents.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">
          No activity events available yet.
        </p>
      ) : (
        <div className="mt-5">
          <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {limit === null ? "Activity" : "Recent activity"}
          </p>
          <ol className="divide-y divide-border/60 border-y border-border/60">
            {(limit === null ? visibleEvents : visibleEvents.slice(0, limit)).map((event) => (
              <li
                key={event.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"
              >
                <span className="w-28 shrink-0 text-xs text-muted-foreground tabular-nums">
                  {event.atLabel}
                </span>
                <span className="w-20 shrink-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {KIND_LABEL[event.kind]}
                </span>
                <div className="min-w-0 flex-1">
                  {event.href ? (
                    <Link
                      href={event.href}
                      className="text-sm font-medium hover:underline"
                    >
                      {event.title}
                    </Link>
                  ) : (
                    <p className="text-sm font-medium">{event.title}</p>
                  )}
                  {event.detail ? (
                    <p className="text-xs text-muted-foreground">{event.detail}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
