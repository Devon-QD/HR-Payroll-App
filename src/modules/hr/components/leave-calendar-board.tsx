import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import type {
  LeaveCalendarDepartmentOption,
  LeaveCalendarEntry,
  LeaveCalendarScope,
} from "@/src/modules/hr/data/get-leave-calendar";
import {
  WEEKDAY_LABELS,
  chunkWeeks,
  eachDayInclusive,
  layoutWeekSegments,
  parseIsoDay,
  shiftCalendarAnchor,
  type CalendarViewMode,
  type WeekSegment,
} from "@/src/modules/hr/lib/leave-calendar-grid";

import { LeaveCalendarDepartmentSelect } from "./leave-calendar-department-select";

/** Requests still on their way through approval: drawn as outlined bars. */
const PENDING_STATUSES = new Set([
  "SUBMITTED",
  "AWAITING_ACKNOWLEDGEMENT",
  "PENDING_APPROVAL",
  "MANAGER_APPROVED",
]);

/** Bars shown per week row in month view before "+N more". */
const MONTH_LANES = 3;

function buildCalendarHref(params: {
  view: CalendarViewMode;
  anchor: string;
  scope: LeaveCalendarScope;
  departmentId: string | null;
}): string {
  const search = new URLSearchParams();
  search.set("view", params.view);
  search.set("anchor", params.anchor);
  if (params.scope !== "all") {
    search.set("scope", params.scope);
  }
  if (params.departmentId && params.scope === "department") {
    search.set("departmentId", params.departmentId);
  }
  return `/people/leave/calendar?${search.toString()}`;
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ").toLowerCase();
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : name;
}

function entryTitle(entry: LeaveCalendarEntry): string {
  return `${entry.employeeName} · ${entry.leaveTypeName} · ${formatDisplayDate(entry.startDate)} – ${formatDisplayDate(entry.endDate)} · ${statusLabel(entry.status)}`;
}

/** Pill-style segmented link (Month / Week, scope). */
function Segment({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-full px-3 py-1 text-xs font-medium transition-colors",
        active
          ? "bg-card text-foreground shadow-card"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function LeaveBar({
  segment,
  week,
  detailed,
}: {
  segment: WeekSegment<LeaveCalendarEntry>;
  week: boolean;
  detailed: boolean;
}) {
  const entry = segment.item;
  const pending = PENDING_STATUSES.has(entry.status);
  const colour = entry.leaveTypeColour;
  return (
    <Link
      href={`/people/leave/${entry.id}`}
      title={entryTitle(entry)}
      data-testid="whos-out-bar"
      className={cn(
        "group flex h-6 min-w-0 items-center gap-1.5 px-1.5 text-xs leading-none transition-[filter] hover:brightness-95",
        segment.startsHere ? "ml-1 rounded-l-full" : "-ml-px",
        segment.endsHere ? "mr-1 rounded-r-full" : "-mr-px",
        pending && "border border-dashed",
      )}
      style={{
        gridColumn: `${segment.startCol + 1} / ${segment.endCol + 2}`,
        gridRow: segment.lane + 1,
        background: pending
          ? `color-mix(in srgb, ${colour} 7%, var(--card))`
          : `color-mix(in srgb, ${colour} 16%, var(--card))`,
        borderColor: pending ? colour : undefined,
        color: `color-mix(in srgb, ${colour} 70%, var(--foreground))`,
      }}
    >
      {segment.startsHere || segment.startCol === 0 ? (
        <>
          <span
            aria-hidden
            className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
            style={{ background: colour }}
          >
            {initials(entry.employeeName)}
          </span>
          <span className="truncate font-semibold">
            {week ? entry.employeeName : shortName(entry.employeeName)}
          </span>
          {detailed ? (
            <span className="truncate opacity-75">· {entry.leaveTypeName}</span>
          ) : null}
        </>
      ) : (
        <span className="sr-only">{entry.employeeName} (continued)</span>
      )}
    </Link>
  );
}

export function LeaveCalendarBoard({
  view,
  anchor,
  from,
  to,
  scope,
  departmentId,
  departments,
  entries,
  teamEmpty,
  canFilterAll,
  myDepartmentId,
  essDepartmentOnly,
}: {
  view: CalendarViewMode;
  anchor: string;
  from: string;
  to: string;
  scope: LeaveCalendarScope;
  departmentId: string | null;
  departments: LeaveCalendarDepartmentOption[];
  entries: LeaveCalendarEntry[];
  teamEmpty: boolean;
  canFilterAll: boolean;
  myDepartmentId: string | null;
  essDepartmentOnly: boolean;
}) {
  const days = eachDayInclusive(parseIsoDay(from), parseIsoDay(to));
  const weeks = chunkWeeks(days);
  const focusMonth = anchor.slice(0, 7);
  const todayIso = todayIsoDate();
  const prevAnchor = shiftCalendarAnchor(view, anchor, -1);
  const nextAnchor = shiftCalendarAnchor(view, anchor, 1);
  const isWeek = view === "week";

  const title = isWeek
    ? `${formatDisplayDate(from)} – ${formatDisplayDate(to)}`
    : new Intl.DateTimeFormat("en-TT", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(parseIsoDay(`${focusMonth}-01`));

  const filterBase = { view, anchor, scope, departmentId };

  // Out today (only when today is on screen), one chip per person.
  const outToday =
    todayIso >= from && todayIso <= to
      ? [
          ...new Map(
            entries
              .filter((e) => e.startDate <= todayIso && e.endDate >= todayIso)
              .map((e) => [e.employeeId, e]),
          ).values(),
        ]
      : [];

  // Leave types on screen, for the legend.
  const legend = [
    ...new Map(entries.map((e) => [e.leaveTypeName, e.leaveTypeColour])).entries(),
  ];
  const anyPending = entries.some((e) => PENDING_STATUSES.has(e.status));

  const departmentHrefs: Record<string, string> = {
    "": buildCalendarHref({ ...filterBase, scope: "all", departmentId: null }),
  };
  for (const department of departments) {
    departmentHrefs[department.id] = buildCalendarHref({
      ...filterBase,
      scope: "department",
      departmentId: department.id,
    });
  }

  return (
    <div className="space-y-4" data-testid="whos-out">
      {/* Toolbar: period + navigation on the left, view and scope on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="min-w-40 text-xl font-semibold tracking-tight text-heading">
            {title}
          </h2>
          <div className="flex items-center gap-1">
            <Link
              href={buildCalendarHref({ ...filterBase, anchor: prevAnchor })}
              aria-label={isWeek ? "Previous week" : "Previous month"}
              className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card hover:bg-muted"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </Link>
            <Link
              href={buildCalendarHref({ ...filterBase, anchor: todayIso })}
              className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
            >
              Today
            </Link>
            <Link
              href={buildCalendarHref({ ...filterBase, anchor: nextAnchor })}
              aria-label={isWeek ? "Next week" : "Next month"}
              className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-card hover:bg-muted"
            >
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canFilterAll ? (
            <>
              <nav aria-label="Whose leave" className="flex rounded-full bg-muted p-0.5">
                <Segment
                  href={buildCalendarHref({ ...filterBase, scope: "all", departmentId: null })}
                  active={scope === "all"}
                >
                  Everyone
                </Segment>
                {myDepartmentId ? (
                  <Segment
                    href={buildCalendarHref({
                      ...filterBase,
                      scope: "department",
                      departmentId: myDepartmentId,
                    })}
                    active={scope === "department" && departmentId === myDepartmentId}
                  >
                    My department
                  </Segment>
                ) : null}
                <Segment
                  href={buildCalendarHref({ ...filterBase, scope: "team", departmentId: null })}
                  active={scope === "team"}
                >
                  My team
                </Segment>
              </nav>
              {departments.length > 0 ? (
                <LeaveCalendarDepartmentSelect
                  departments={departments}
                  value={scope === "department" ? (departmentId ?? "") : ""}
                  hrefFor={departmentHrefs}
                />
              ) : null}
            </>
          ) : (
            <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
              Your department
            </span>
          )}
          <nav aria-label="Calendar view" className="flex rounded-full bg-muted p-0.5">
            <Segment href={buildCalendarHref({ ...filterBase, view: "month" })} active={!isWeek}>
              Month
            </Segment>
            <Segment href={buildCalendarHref({ ...filterBase, view: "week" })} active={isWeek}>
              Week
            </Segment>
          </nav>
        </div>
      </div>

      {outToday.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="whos-out-today">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Out today
          </span>
          {outToday.map((entry) => (
            <Link
              key={entry.employeeId}
              href={`/people/leave/${entry.id}`}
              title={entryTitle(entry)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card py-0.5 pr-2.5 pl-0.5 text-xs font-medium hover:bg-muted"
            >
              <span
                aria-hidden
                className="inline-flex size-5 items-center justify-center rounded-full text-[9px] font-bold text-white"
                style={{ background: entry.leaveTypeColour }}
              >
                {initials(entry.employeeName)}
              </span>
              {entry.employeeName}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="min-w-[44rem]">
          <div className="grid grid-cols-7 border-b border-border">
            {WEEKDAY_LABELS.map((label, index) => (
              <div
                key={label}
                className={cn(
                  "px-3 py-2.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase",
                  index >= 5 && "bg-muted/30",
                )}
              >
                {label}
              </div>
            ))}
          </div>

          {weeks.map((week) => {
            const segments = layoutWeekSegments(week, entries);
            const laneLimit = isWeek ? Number.POSITIVE_INFINITY : MONTH_LANES;
            const shown = segments.filter((s) => s.lane < laneLimit);
            const lanes = Math.max(
              isWeek ? 3 : MONTH_LANES,
              Math.min(laneLimit, shown.reduce((max, s) => Math.max(max, s.lane + 1), 0)),
            );
            const hiddenPerDay = week.map(
              (_, col) =>
                segments.filter(
                  (s) => s.lane >= laneLimit && s.startCol <= col && s.endCol >= col,
                ).length,
            );
            const awayPerDay = week.map(
              (day) =>
                new Set(
                  entries
                    .filter((e) => e.startDate <= day && e.endDate >= day)
                    .map((e) => e.employeeId),
                ).size,
            );

            return (
              <div
                key={week[0]}
                className="relative border-b border-border last:border-b-0"
                style={{ minHeight: `${2.5 + lanes * 1.75 + 1.25}rem` }}
              >
                {/* Day backgrounds and numbers. */}
                <div className="absolute inset-0 grid grid-cols-7">
                  {week.map((day, col) => {
                    const inMonth = isWeek || day.startsWith(focusMonth);
                    const isToday = day === todayIso;
                    return (
                      <div
                        key={day}
                        className={cn(
                          "flex flex-col border-r border-border/60 px-2 pt-2 last:border-r-0",
                          col >= 5 && "bg-muted/30",
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={cn(
                              "inline-flex size-7 items-center justify-center rounded-full text-xs font-medium tabular-nums",
                              isToday && "bg-primary font-semibold text-primary-foreground",
                              !isToday && !inMonth && "text-muted-foreground/50",
                            )}
                            aria-current={isToday ? "date" : undefined}
                          >
                            {Number(day.slice(8, 10))}
                          </span>
                          {awayPerDay[col] >= 2 ? (
                            <span
                              className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning-foreground"
                              title={`${awayPerDay[col]} people away`}
                            >
                              {awayPerDay[col]} away
                            </span>
                          ) : null}
                        </div>
                        {hiddenPerDay[col] > 0 ? (
                          <span className="mt-auto pb-1.5 text-[11px] font-medium text-muted-foreground">
                            +{hiddenPerDay[col]} more
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {/* Leave bars, spanning the days they cover. */}
                <div
                  className="relative grid grid-cols-7 gap-y-1 pt-10"
                  style={{ gridAutoRows: "1.5rem" }}
                >
                  {shown.map((segment) => (
                    <LeaveBar
                      key={`${segment.item.id}-${week[0]}`}
                      segment={segment}
                      week={isWeek}
                      detailed={isWeek || segment.endCol - segment.startCol >= 2}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {legend.map(([name, colour]) => (
          <span key={name} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-full" style={{ background: colour }} />
            {name}
          </span>
        ))}
        {anyPending ? (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-4 rounded-full border border-dashed border-muted-foreground" />
            Awaiting approval
          </span>
        ) : null}
        <span className="ml-auto">
          {teamEmpty
            ? "No direct reports found for your position. Try My department or Everyone."
            : entries.length === 0
              ? "No leave in this period."
              : "Leave types only. Reasons and medical documents stay private."}
          {essDepartmentOnly ? " Showing your department." : null}
        </span>
      </div>
    </div>
  );
}
