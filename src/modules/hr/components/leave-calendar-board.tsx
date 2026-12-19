import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import type {
  LeaveCalendarDepartmentOption,
  LeaveCalendarEntry,
  LeaveCalendarScope,
  LeaveCalendarTeam,
} from "@/src/modules/hr/data/get-leave-calendar";
import type { OrganizationHolidayRecord } from "@/src/modules/hr/data/get-organization-holidays";
import type {
  CalendarEvent,
  CalendarEventKind,
  CalendarKind,
} from "@/src/modules/hr/lib/calendar-events";
import {
  parseIsoDay,
  shiftCalendarAnchor,
  type CalendarViewMode,
} from "@/src/modules/hr/lib/leave-calendar-grid";

import { LeaveCalendarDepartmentSelect } from "./leave-calendar-department-select";
import { WhosOutHolidays, WhosOutHolidaysPrompt } from "./whos-out-holidays";
import type { LeavePlanAccess } from "@/src/modules/hr/data/get-leave-plan-access";
import type { CalendarArtIndex } from "@/src/modules/appearance/lib/calendar-art";
import { WhosOutLive } from "./whos-out-live";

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
        "rounded-full px-3 py-1 text-xs transition-colors",
        active ? "font-semibold" : "font-medium",
      )}
    >
      {children}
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
  restricted = false,
  today,
  holidays,
  teams,
  events,
  eventKinds,
  hiddenKinds,
  viewerUserId,
  canManageHolidays,
  holidayRecords,
  planAccess,
  viewerEmployeeId = null,
  startPlanning = false,
  art = null,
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
  restricted?: boolean;
  today: string;
  holidays: Record<string, string>;
  teams: LeaveCalendarTeam[];
  events: CalendarEvent[];
  eventKinds: CalendarEventKind[];
  hiddenKinds: CalendarKind[];
  viewerUserId: string;
  canManageHolidays: boolean;
  holidayRecords: OrganizationHolidayRecord[];
  planAccess?: LeavePlanAccess;
  viewerEmployeeId?: string | null;
  startPlanning?: boolean;
  /** Calendar pictures, or null when they are switched off. */
  art?: CalendarArtIndex | null;
}) {
  const focusMonth = anchor.slice(0, 7);
  const todayIso = today;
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

  const toolbar = (
    <>
        {/* Toolbar: period + navigation on the left, view and scope on the right. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="min-w-40 text-xl font-semibold tracking-tight">
              {title}
            </h2>
            <div className="flex items-center gap-1">
              <Link
                href={buildCalendarHref({ ...filterBase, anchor: prevAnchor })}
                aria-label={isWeek ? "Previous week" : "Previous month"}
                className="wo-band-chip inline-flex size-8 items-center justify-center rounded-full"
              >
                <ChevronLeft className="size-4" aria-hidden />
              </Link>
              <Link
                href={buildCalendarHref({ ...filterBase, anchor: todayIso })}
                className="wo-band-chip inline-flex h-8 items-center rounded-full px-3 text-xs font-medium"
              >
                Today
              </Link>
              <Link
                href={buildCalendarHref({ ...filterBase, anchor: nextAnchor })}
                aria-label={isWeek ? "Next week" : "Next month"}
                className="wo-band-chip inline-flex size-8 items-center justify-center rounded-full"
              >
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canFilterAll ? (
              <>
                <nav aria-label="Whose leave" className="wo-band-seg flex rounded-full p-0.5">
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
              <span className="wo-band-chip rounded-full px-3 py-1 text-xs font-medium">
                Your department
              </span>
            )}
            <nav aria-label="Calendar view" className="wo-band-seg flex rounded-full p-0.5">
              <Segment href={buildCalendarHref({ ...filterBase, view: "month" })} active={!isWeek}>
                Month
              </Segment>
              <Segment href={buildCalendarHref({ ...filterBase, view: "week" })} active={isWeek}>
                Week
              </Segment>
            </nav>
          </div>
        </div>
    </>
  );

  const actions = (
    <>
      <Link
        href={canFilterAll ? "/people/leave" : "/me/leave"}
        className="wo-band-chip inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold"
      >
        {canFilterAll ? "Open leave queue" : "My leave"}
      </Link>
      {canManageHolidays ? (
        <WhosOutHolidays records={holidayRecords} initialYear={Number(focusMonth.slice(0, 4))} />
      ) : null}
    </>
  );

  return (
    <div className="space-y-4" data-testid="whos-out">
      <WhosOutLive
        view={view}
        focusMonth={focusMonth}
        from={from}
        to={to}
        today={today}
        entries={entries}
        holidays={holidays}
        teams={teams}
        events={events}
        eventKinds={eventKinds}
        hiddenKinds={hiddenKinds}
        viewerUserId={viewerUserId}
        planAccess={planAccess}
        startPlanning={startPlanning}
        viewerEmployeeId={viewerEmployeeId}
        teamEmpty={teamEmpty}
        art={art}
        essDepartmentOnly={essDepartmentOnly}
        restricted={restricted}
        toolbar={toolbar}
        actions={actions}
        notice={
          canManageHolidays ? (
            <WhosOutHolidaysPrompt records={holidayRecords} year={Number(focusMonth.slice(0, 4))} />
          ) : null
        }
      />
    </div>
  );
}
