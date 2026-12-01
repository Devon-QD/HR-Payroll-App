import { todayIsoDate } from "@/src/lib/today";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { formatDisplayDate } from "@/src/lib/format";
import type {
  LeaveCalendarDepartmentOption,
  LeaveCalendarEntry,
  LeaveCalendarScope,
} from "@/src/modules/hr/data/get-leave-calendar";
import {
  WEEKDAY_LABELS,
  chunkWeeks,
  eachDayInclusive,
  parseIsoDay,
  shiftCalendarAnchor,
  type CalendarViewMode,
} from "@/src/modules/hr/lib/leave-calendar-grid";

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

function entriesForDay(
  day: string,
  byDay: Map<string, LeaveCalendarEntry[]>,
): LeaveCalendarEntry[] {
  return byDay.get(day) ?? [];
}

function DayCell({
  day,
  entries,
  inFocusMonth,
  isToday,
}: {
  day: string;
  entries: LeaveCalendarEntry[];
  inFocusMonth: boolean;
  isToday: boolean;
}) {
  const uniquePeople = new Set(entries.map((row) => row.employeeId));
  const overlap =
    uniquePeople.size >= 3
      ? `${uniquePeople.size} away`
      : uniquePeople.size === 2
        ? "2 away"
        : null;
  const dayNumber = Number(day.slice(8, 10));
  const visible = entries.slice(0, 3);
  const overflow = entries.length - visible.length;

  return (
    <div
      className={cn(
        "min-h-28 border-b border-r border-border/60 p-2",
        !inFocusMonth && "bg-muted/20 text-muted-foreground",
        isToday && "bg-muted/35",
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span
          className={cn(
            "text-xs font-medium tabular-nums",
            isToday && "text-foreground",
          )}
        >
          {dayNumber}
        </span>
        {overlap ? (
          <span className="text-xs text-warning-foreground">
            {overlap}
          </span>
        ) : null}
      </div>
      <ul className="space-y-1">
        {visible.map((entry) => (
          <li key={`${day}-${entry.id}`}>
            <Link
              href={`/people/leave/${entry.id}`}
              className="block truncate rounded-sm px-1 py-0.5 text-xs leading-tight hover:bg-background"
              style={{
                borderLeft: `3px solid ${entry.leaveTypeColour}`,
              }}
              title={`${entry.employeeName} · ${entry.leaveTypeName} · ${statusLabel(entry.status)}${
                entry.requiresDocument ? " · medical docs private" : ""
              }`}
            >
              <span className="font-medium">{entry.employeeName}</span>
              <span className="text-muted-foreground">
                {" "}
                · {entry.leaveTypeName}
              </span>
            </Link>
          </li>
        ))}
        {overflow > 0 ? (
          <li className="px-1 text-xs text-muted-foreground">
            +{overflow} more
          </li>
        ) : null}
      </ul>
    </div>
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
  const byDay = new Map<string, LeaveCalendarEntry[]>();
  for (const entry of entries) {
    const cursor = parseIsoDay(entry.startDate);
    const end = parseIsoDay(entry.endDate);
    while (cursor.getTime() <= end.getTime()) {
      const key = cursor.toISOString().slice(0, 10);
      if (key >= from && key <= to) {
        const list = byDay.get(key) ?? [];
        list.push(entry);
        byDay.set(key, list);
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  const days = eachDayInclusive(parseIsoDay(from), parseIsoDay(to));
  const weeks = chunkWeeks(days);
  const focusMonth = anchor.slice(0, 7);
  const todayIso = todayIsoDate();
  const prevAnchor = shiftCalendarAnchor(view, anchor, -1);
  const nextAnchor = shiftCalendarAnchor(view, anchor, 1);

  const title =
    view === "week"
      ? `Week of ${formatDisplayDate(anchor)}`
      : new Intl.DateTimeFormat("en-TT", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(parseIsoDay(`${focusMonth}-01`));

  const filterBase = { view, anchor, scope, departmentId };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={buildCalendarHref({ ...filterBase, anchor: prevAnchor })}
            className="rounded-lg border border-border px-2.5 py-1.5 text-sm hover:bg-muted/30"
          >
            Previous
          </Link>
          <Link
            href={buildCalendarHref({
              ...filterBase,
              anchor: todayIso,
            })}
            className="rounded-lg border border-border px-2.5 py-1.5 text-sm hover:bg-muted/30"
          >
            Today
          </Link>
          <Link
            href={buildCalendarHref({ ...filterBase, anchor: nextAnchor })}
            className="rounded-lg border border-border px-2.5 py-1.5 text-sm hover:bg-muted/30"
          >
            Next
          </Link>
          <h2 className="ml-1 text-sm font-semibold">{title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={buildCalendarHref({ ...filterBase, view: "month" })}
            className={cn(
              "px-2.5 py-1.5 text-sm",
              view === "month"
                ? "bg-foreground text-background"
                : "rounded-xl border border-border hover:bg-muted/30",
            )}
          >
            Month
          </Link>
          <Link
            href={buildCalendarHref({ ...filterBase, view: "week" })}
            className={cn(
              "px-2.5 py-1.5 text-sm",
              view === "week"
                ? "bg-foreground text-background"
                : "rounded-xl border border-border hover:bg-muted/30",
            )}
          >
            Week
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canFilterAll ? (
          <>
            <Link
              href={buildCalendarHref({
                ...filterBase,
                scope: "all",
                departmentId: null,
              })}
              className={cn(
                "px-2.5 py-1.5 text-xs",
                scope === "all"
                  ? "bg-muted font-medium"
                  : "rounded-xl border border-border/70 hover:bg-muted/20",
              )}
            >
              All org
            </Link>
            {myDepartmentId ? (
              <Link
                href={buildCalendarHref({
                  ...filterBase,
                  scope: "department",
                  departmentId: myDepartmentId,
                })}
                className={cn(
                  "px-2.5 py-1.5 text-xs",
                  scope === "department" && departmentId === myDepartmentId
                    ? "bg-muted font-medium"
                    : "rounded-xl border border-border/70 hover:bg-muted/20",
                )}
              >
                My department
              </Link>
            ) : null}
            <Link
              href={buildCalendarHref({
                ...filterBase,
                scope: "team",
                departmentId: null,
              })}
              className={cn(
                "px-2.5 py-1.5 text-xs",
                scope === "team"
                  ? "bg-muted font-medium"
                  : "rounded-xl border border-border/70 hover:bg-muted/20",
              )}
            >
              My team
            </Link>
          </>
        ) : (
          <Badge variant="secondary">Your department</Badge>
        )}

        {canFilterAll && departments.length > 0 ? (
          <form method="get" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="anchor" value={anchor} />
            <input type="hidden" name="scope" value="department" />
            <label htmlFor="departmentId" className="sr-only">
              Department
            </label>
            <select
              id="departmentId"
              name="departmentId"
              defaultValue={scope === "department" ? (departmentId ?? "") : ""}
              className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
            >
              <option value="">All departments…</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-lg border border-border px-2 py-1 text-xs hover:bg-muted/30"
            >
              Filter
            </button>
          </form>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground">
        Staffing view only — leave type names are shown; medical attachments and
        reasons stay confidential.
        {essDepartmentOnly
          ? " Showing your department."
          : null}
      </p>

      {teamEmpty ? (
        <HubEmptyState message="No direct reports found for your position — try My department or All org." />
      ) : entries.length === 0 ? (
        <HubEmptyState message="No leave in this window." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <div className="grid min-w-[44rem] grid-cols-7 border-b border-border/60 bg-muted/20">
            {WEEKDAY_LABELS.map((label) => (
              <div
                key={label}
                className="border-r border-border/60 px-2 py-2 text-center text-xs font-medium text-muted-foreground last:border-r-0"
              >
                {label}
              </div>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="grid min-w-[44rem] grid-cols-7">
              {week.map((day) => (
                <DayCell
                  key={day}
                  day={day}
                  entries={entriesForDay(day, byDay)}
                  inFocusMonth={
                    view === "week" ? true : day.startsWith(focusMonth)
                  }
                  isToday={day === todayIso}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
