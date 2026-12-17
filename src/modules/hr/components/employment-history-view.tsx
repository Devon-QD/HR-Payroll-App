import { createElement } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  Hourglass,
  Palmtree,
  PartyPopper,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { HistoryActivityList } from "@/src/modules/hr/components/history-activity-list";
import type { EmployeeTimelinePayload } from "@/src/modules/hr/data/get-employee-timeline";
import {
  buildComingUp,
  buildHistoryBar,
  buildKeyDates,
  groupHistoryEvents,
  liveContracts,
  type ComingUpItem,
  type HistoryBar,
  type HistoryBarSegmentKind,
  type HistoryKeyDates,
  type HistoryViewer,
} from "@/src/modules/hr/lib/employment-history";

const SEGMENT_COLOUR: Record<HistoryBarSegmentKind, string> = {
  probation: "var(--nx-history-probation)",
  earlier: "var(--nx-history-earlier)",
  current: "var(--nx-history-current)",
  ending: "var(--nx-history-ending)",
  gap: "transparent",
};

const SEGMENT_LABEL: Record<Exclude<HistoryBarSegmentKind, "gap">, string> = {
  probation: "Probation",
  earlier: "Earlier contract",
  current: "Current contract",
  ending: "Final 3 months",
};

const COMING_UP_ICON: Record<ComingUpItem["icon"], LucideIcon> = {
  probation: Hourglass,
  renewal: RefreshCw,
  "vacation-risk": AlertTriangle,
  leave: Palmtree,
  anniversary: PartyPopper,
  "contract-end": CalendarClock,
};

function EmploymentBar({ bar }: { bar: HistoryBar }) {
  const kinds = new Set(bar.segments.map((segment) => segment.kind));
  const legend = (Object.keys(SEGMENT_LABEL) as (keyof typeof SEGMENT_LABEL)[]).filter((kind) => kinds.has(kind));
  return (
    <div className="min-w-0" data-testid="history-bar">
      {bar.contracts.length ? (
        <div className="relative mb-1 hidden h-4 text-[11px] text-muted-foreground sm:block">
          {bar.contracts.map((label) => (
            <span key={label.id} className="absolute truncate" style={{ left: `${label.left}%`, maxWidth: `${label.width}%` }}>
              {label.label}
            </span>
          ))}
        </div>
      ) : null}
      <div className="relative h-3">
        <div className="absolute inset-0 overflow-hidden rounded-full">
        {bar.segments.map((segment) =>
          segment.kind === "gap" ? (
            <span
              key={`${segment.kind}-${segment.from}`}
              className="absolute top-[5px] h-0.5 bg-border"
              style={{ left: `${segment.left}%`, width: `${segment.width}%` }}
              title={`Between contracts · ${formatDisplayDate(segment.from)} – ${formatDisplayDate(segment.to)}`}
            />
          ) : (
            <span
              key={`${segment.kind}-${segment.from}`}
              className="absolute inset-y-0"
              style={{ left: `${segment.left}%`, width: `${segment.width}%`, background: SEGMENT_COLOUR[segment.kind] }}
              title={`${SEGMENT_LABEL[segment.kind]} · ${formatDisplayDate(segment.from)} – ${formatDisplayDate(segment.to)}`}
            />
          ),
        )}
        </div>
        {bar.leaveTicks.map((tick) =>
          tick.href ? (
            <Link
              key={tick.id}
              href={tick.href}
              className="absolute -top-1 h-5 w-1 rounded-sm bg-[var(--nx-history-leave)] ring-2 ring-card hover:scale-x-150"
              style={{ left: `calc(${tick.left}% - 2px)` }}
              title={tick.label}
              aria-label={tick.label}
            />
          ) : (
            <span key={tick.id} className="absolute -top-1 h-5 w-1 rounded-sm bg-[var(--nx-history-leave)] ring-2 ring-card" style={{ left: `calc(${tick.left}% - 2px)` }} title={tick.label} />
          ),
        )}
        {bar.todayLeft !== null ? (
          <span className="absolute -top-1.5 h-6 w-0.5 rounded bg-foreground" style={{ left: `calc(${bar.todayLeft}% - 1px)` }} title="Today" />
        ) : null}
      </div>
      <div className="mt-2 flex justify-between gap-3 text-[11px] text-muted-foreground">
        <span>Started {formatDisplayDate(bar.start)}</span>
        {bar.openEnded ? <span>No end date</span> : <span>Ends {formatDisplayDate(bar.end)}</span>}
      </div>
      <div className="mt-2 hidden flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground sm:flex">
        {legend.map((kind) => (
          <span key={kind} className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-sm" style={{ background: SEGMENT_COLOUR[kind] }} aria-hidden="true" />
            {SEGMENT_LABEL[kind]}
          </span>
        ))}
        {bar.leaveTicks.length ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-1 rounded-sm bg-[var(--nx-history-leave)]" aria-hidden="true" />
            Leave (point to see dates)
          </span>
        ) : null}
        {bar.todayLeft !== null ? (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-0.5 bg-foreground" aria-hidden="true" />
            Today
          </span>
        ) : null}
      </div>
    </div>
  );
}

function KeyDates({ keys }: { keys: HistoryKeyDates }) {
  const rows: { label: string; value: string; warn?: boolean }[] = [];
  if (keys.service) rows.push({ label: "Service", value: keys.service });
  if (keys.contractEnd) rows.push({ label: "Contract ends", value: keys.contractEnd.label, warn: keys.contractEnd.warn });
  if (keys.vacationLeft !== null) rows.push({ label: "Vacation left", value: `${keys.vacationLeft} ${keys.vacationLeft === 1 ? "day" : "days"}` });
  if (!rows.length) return null;
  return (
    <dl className="grid grid-cols-3 gap-2 text-xs sm:flex sm:min-w-44 sm:flex-col sm:gap-1.5 sm:border-l sm:pl-4" data-testid="history-key-dates">
      {rows.map((row) => (
        <div
          key={row.label}
          className={cn(
            "rounded-md px-2 py-1.5 text-center sm:flex sm:justify-between sm:gap-3 sm:rounded-none sm:p-0 sm:text-left",
            row.warn ? "bg-warning/10 sm:bg-transparent" : "bg-muted/60 sm:bg-transparent",
          )}
        >
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className={cn("font-medium tabular-nums", row.warn && "text-warning-ink")}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ComingUp({ items }: { items: ComingUpItem[] }) {
  if (!items.length) return null;
  return (
    <section className="nx-calm-card" aria-labelledby="history-coming-up" data-testid="history-coming-up">
      <h2 id="history-coming-up" className="mb-3 text-[0.9375rem] font-semibold text-heading">
        Coming up
      </h2>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        {items.map((item) => {
          const content = (
            <>
              <span className={cn("flex items-center gap-1.5 text-xs font-medium", item.warn ? "text-warning-ink" : "text-heading")}>
                {createElement(COMING_UP_ICON[item.icon], { className: "size-3.5 shrink-0", "aria-hidden": true })}
                {item.title}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span>
            </>
          );
          const className = cn(
            "block rounded-lg border px-3 py-2",
            item.warn ? "border-warning/40 bg-warning/10" : "border-border",
          );
          return (
            <li key={item.id}>
              {item.href ? (
                <Link href={item.href} className={cn(className, "transition-colors hover:bg-muted/60")}>
                  {content}
                </Link>
              ) : (
                <div className={className}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * History tab (employee record and My Profile): employment bar with key
 * dates, what's coming up, and the activity list.
 */
export function EmploymentHistoryView({
  timeline,
  viewer,
  actions,
}: {
  timeline: EmployeeTimelinePayload;
  viewer: HistoryViewer;
  actions?: React.ReactNode;
}) {
  const { today } = timeline;
  const bar = buildHistoryBar({
    hireDate: timeline.hireDate,
    terminationDate: timeline.terminationDate,
    contracts: timeline.contracts,
    leaves: timeline.leaves,
    today,
  });
  const keys = buildKeyDates({
    hireDate: timeline.hireDate,
    terminationDate: timeline.terminationDate,
    contracts: timeline.contracts,
    vacationAvailable: timeline.vacationAvailable,
    today,
    viewer,
  });
  const comingUp = buildComingUp({
    hireDate: timeline.hireDate,
    terminationDate: timeline.terminationDate,
    contracts: timeline.contracts,
    leaves: timeline.leaves,
    vacationAtRisk: timeline.vacationAtRisk,
    today,
    viewer,
    contractHref: timeline.links.contracts,
    probationWarningDays: timeline.probationWarningDays,
  });
  const firstContract = liveContracts(timeline.contracts)[0]?.startDate ?? null;
  const startDate =
    timeline.hireDate && firstContract
      ? timeline.hireDate < firstContract
        ? timeline.hireDate
        : firstContract
      : timeline.hireDate ?? firstContract;
  const { groups, beforeJoining } = groupHistoryEvents(timeline.events, startDate);

  return (
    <div className="flex flex-col gap-4" data-testid="employment-history">
      <section className="nx-calm-card" aria-labelledby="history-employment">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="history-employment" className="text-[0.9375rem] font-semibold text-heading">
            Employment
          </h2>
          {actions}
        </div>
        {bar ? (
          <div className="flex flex-col gap-4 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <EmploymentBar bar={bar} />
            <KeyDates keys={keys} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No start date or contract is recorded yet.</p>
        )}
      </section>
      <ComingUp items={comingUp} />
      <HistoryActivityList groups={groups} beforeJoining={beforeJoining} />
    </div>
  );
}
