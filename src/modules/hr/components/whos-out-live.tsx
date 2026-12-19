"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import {
  Award,
  Cake,
  CalendarRange,
  ClipboardList,
  DoorOpen,
  FileClock,
  Hourglass,
  UserPlus,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type {
  LeaveCalendarEntry,
  LeaveCalendarTeam,
} from "@/src/modules/hr/data/get-leave-calendar";
import type { LeavePlanAccess } from "@/src/modules/hr/data/get-leave-plan-access";
import { CalendarArt } from "@/src/modules/appearance/components/calendar-art-scene";
import { holidayArtKey, monthSlot, QUIET_SLOT, type CalendarArtIndex } from "@/src/modules/appearance/lib/calendar-art";
import { LeavePlanner } from "@/src/modules/hr/components/leave-planner";
import { dragPlanRange, extendPlanRange, inPlanRange, type PlanRange } from "@/src/modules/hr/lib/leave-plan";
import {
  CALENDAR_KINDS,
  CALENDAR_KIND_COLOURS,
  CALENDAR_KIND_LABELS,
  CALENDAR_LEAVE_KINDS,
  leaveKind,
  writeHiddenCalendarKinds,
  type CalendarEvent,
  type CalendarEventKind,
  type CalendarKind,
} from "@/src/modules/hr/lib/calendar-events";
import {
  WEEKDAY_LABELS,
  chunkWeeks,
  eachDayInclusive,
  layoutWeekSegments,
  parseIsoDay,
  type CalendarViewMode,
  type WeekSegment,
} from "@/src/modules/hr/lib/leave-calendar-grid";
import {
  addIsoDays,
  coverLevel,
  isOnLeaveNow,
  isPendingLeave,
  isWorkingDay,
  leavePhase,
  leaveProgress,
  peopleOutOn,
  type CoverLevel,
  type LeavePhase,
} from "@/src/modules/hr/lib/whos-out-live";

import "./whos-out-live.css";

/** Bars shown per week row in month view before "+N more". */
const MONTH_LANES = 3;
/** Seats drawn per team before "+N". */
const MAX_SEATS = 24;

const shortDate = new Intl.DateTimeFormat("en-TT", { day: "numeric", month: "short", timeZone: "UTC" });
const weekdayDate = new Intl.DateTimeFormat("en-TT", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const fmtShort = (iso: string) => shortDate.format(parseIsoDay(iso));
const fmtDay = (iso: string) => weekdayDate.format(parseIsoDay(iso));

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : name;
}

function plural(count: number, word: string): string {
  if (word === "person") return `${count} ${count === 1 ? "person" : "people"}`;
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const colourVar = (entry: LeaveCalendarEntry) => ({ "--wo-c": entry.leaveTypeColour }) as CSSProperties;

const COVER_STYLES: Record<CoverLevel, string> = {
  covered: "bg-success-bg text-success",
  atMinimum: "bg-warning-bg text-warning-ink ring-1 ring-inset ring-warning/40",
  below: "bg-destructive-bg text-destructive ring-1 ring-inset ring-destructive/50",
  unknown: "bg-muted text-muted-foreground",
};

const COVER_LABELS: Record<CoverLevel, string> = {
  covered: "Covered",
  atMinimum: "At minimum",
  below: "Below minimum",
  unknown: "No staff",
};

const PHASE_LABEL: Record<LeavePhase, (entry: LeaveCalendarEntry) => string> = {
  live: () => "On leave now",
  upcoming: (e) => `Starts ${fmtDay(e.startDate)}`,
  pending: () => "Awaiting approval",
  finished: () => "Back at work",
};

const PHASE_STYLE: Record<LeavePhase, string> = {
  live: "bg-success-bg text-success",
  upcoming: "bg-tint text-primary",
  pending: "bg-warning-bg text-warning-ink",
  finished: "bg-muted text-muted-foreground",
};

const EVENT_ICONS: Record<CalendarEventKind, LucideIcon> = {
  birthday: Cake,
  anniversary: Award,
  probation: Hourglass,
  contract: FileClock,
  starter: UserPlus,
  leaver: DoorOpen,
  task: ClipboardList,
  payroll: Wallet,
};

const kindVar = (kind: CalendarKind) => ({ "--wo-c": CALENDAR_KIND_COLOURS[kind] }) as CSSProperties;

/** Leave bars and one-day events share the calendar's lanes. */
type GridItem = { startDate: string; endDate: string } & (
  | { entry: LeaveCalendarEntry; event?: undefined }
  | { event: CalendarEvent; entry?: undefined }
);

type Selection =
  | { kind: "entry"; id: string }
  | { kind: "event"; id: string }
  | { kind: "day"; day: string }
  | null;

export function WhosOutLive({
  view,
  focusMonth,
  from,
  to,
  today,
  entries,
  holidays,
  teams,
  events,
  eventKinds,
  hiddenKinds,
  viewerUserId,
  teamEmpty,
  essDepartmentOnly,
  restricted = false,
  toolbar,
  actions,
  notice,
  planAccess,
  viewerEmployeeId = null,
  startPlanning = false,
  art = null,
}: {
  view: CalendarViewMode;
  /** YYYY-MM of the month on screen (month view). */
  focusMonth: string;
  from: string;
  to: string;
  today: string;
  entries: LeaveCalendarEntry[];
  holidays: Record<string, string>;
  teams: LeaveCalendarTeam[];
  /** Birthdays, probation endings and the dashboard's other dates in the window. */
  events: CalendarEvent[];
  /** The kinds of event this viewer may see. */
  eventKinds: CalendarEventKind[];
  /** Switches this person turned off earlier. */
  hiddenKinds: CalendarKind[];
  viewerUserId: string;
  teamEmpty: boolean;
  essDepartmentOnly: boolean;
  /** The viewer sees only part of the organisation (Who's Out visibility). */
  restricted?: boolean;
  /** Period navigation and filters, drawn inside the band. */
  toolbar?: ReactNode;
  /** Band actions (leave queue link, Holidays). */
  actions?: ReactNode;
  /** Optional notice under the band (e.g. no holidays set up yet). */
  notice?: ReactNode;
  /** Plan my leave: for the viewer, for people they may request leave for. */
  planAccess?: LeavePlanAccess;
  viewerEmployeeId?: string | null;
  /** Open with Plan my leave on (?plan=1). */
  startPlanning?: boolean;
  /** Calendar pictures (Settings → Branding & sign-in page), or null when switched off. */
  art?: CalendarArtIndex | null;
}) {
  const isWeek = view === "week";
  const holidaySet = useMemo(() => new Set(Object.keys(holidays)), [holidays]);
  const days = useMemo(() => eachDayInclusive(parseIsoDay(from), parseIsoDay(to)), [from, to]);
  const weeks = useMemo(() => chunkWeeks(days), [days]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const windowEntries = useMemo(
    () => entries.filter((e) => e.startDate <= to && e.endDate >= from),
    [entries, from, to],
  );

  // ---- Show on calendar ----
  // The switches change the calendar only. Today's numbers, the side panels and
  // team cover always count everyone, so hiding sick leave never hides a gap.
  const [hidden, setHidden] = useState<readonly CalendarKind[]>(hiddenKinds);
  const changeHidden = (next: readonly CalendarKind[]) => {
    setHidden(next);
    setSelection(null);
    writeHiddenCalendarKinds(viewerUserId, next);
  };
  const availableKinds = CALENDAR_KINDS.filter(
    (kind) =>
      kind === "holiday" ||
      (CALENDAR_LEAVE_KINDS as readonly CalendarKind[]).includes(kind) ||
      (eventKinds as readonly CalendarKind[]).includes(kind),
  );
  const shownEntries = useMemo(
    () => windowEntries.filter((e) => !hidden.includes(leaveKind(e.leaveTypeCategory))),
    [windowEntries, hidden],
  );
  const shownEvents = useMemo(() => events.filter((e) => !hidden.includes(e.kind)), [events, hidden]);
  const gridItems = useMemo<GridItem[]>(
    () => [
      ...shownEntries.map((entry) => ({ startDate: entry.startDate, endDate: entry.endDate, entry })),
      ...shownEvents.map((event) => ({ startDate: event.startDate, endDate: event.endDate, event })),
    ],
    [shownEntries, shownEvents],
  );
  const holidaysShown = !hidden.includes("holiday");
  // "2 out" stays the true count while any leave shows; it goes when all leave is off.
  const leaveShown = CALENDAR_LEAVE_KINDS.some((kind) => !hidden.includes(kind));

  // Which team each person belongs to (departments, or "My team").
  const teamOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const team of teams) for (const m of team.members) map.set(m.id, team.id);
    return map;
  }, [teams]);
  const entriesByTeam = useMemo(() => {
    const map = new Map<string, LeaveCalendarEntry[]>();
    for (const entry of entries) {
      const teamId = teamOf.get(entry.employeeId);
      if (!teamId) continue;
      const list = map.get(teamId) ?? [];
      list.push(entry);
      map.set(teamId, list);
    }
    return map;
  }, [entries, teamOf]);

  const teamCover = (team: LeaveCalendarTeam, day: string) => {
    const out = peopleOutOn(entriesByTeam.get(team.id) ?? [], day);
    return {
      out,
      atWork: Math.max(0, team.members.length - out.length),
      level: coverLevel({ headcount: team.members.length, out: out.length, minimumOnDuty: team.minimumOnDuty }),
    };
  };

  // ---- Today at a glance ----
  const liveNow = useMemo(
    () =>
      entries
        .filter((e) => isOnLeaveNow(e, today))
        .map((e) => ({ entry: e, progress: leaveProgress(e, today, holidaySet) }))
        .sort((a, b) => (a.progress.backOn < b.progress.backOn ? -1 : a.progress.backOn > b.progress.backOn ? 1 : 0)),
    [entries, today, holidaySet],
  );
  const headcount = teams.reduce((sum, t) => sum + t.members.length, 0);
  const weekAhead = addIsoDays(today, 7);
  const backWithinWeek = liveNow.filter((l) => l.progress.backOn <= weekAhead).length;
  const awaiting = entries.filter((e) => isPendingLeave(e.status) && e.endDate >= today).length;
  const anyMinimum = teams.some((t) => t.minimumOnDuty !== null);
  const nextGap = useMemo(() => {
    for (let day = today; day <= addIsoDays(today, 14); day = addIsoDays(day, 1)) {
      if (!isWorkingDay(day, holidaySet)) continue;
      for (const team of teams) {
        if (team.minimumOnDuty === null) continue;
        const cover = teamCover(team, day);
        if (cover.level === "below") return { day, team, atWork: cover.atWork };
      }
    }
    return null;
    // teamCover only reads the memoised maps listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, holidaySet, teams, entriesByTeam]);

  const upcoming = entries
    .filter((e) => e.startDate > today && e.startDate <= addIsoDays(today, 14))
    .sort((a, b) => (a.startDate < b.startDate ? -1 : 1));

  // ---- Popover ----
  const [selection, setSelection] = useState<Selection>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const selectedId = selection?.kind === "entry" || selection?.kind === "event" ? selection.id : null;
  const selectedEvent = selection?.kind === "event" ? events.find((e) => e.id === selection.id) : undefined;

  function openEntry(id: string, from: HTMLElement) {
    returnFocus.current = from;
    let target = from;
    if (!from.dataset.entryId) {
      // From the side panels: point at the bar in the calendar when it is on screen.
      const bar = calendarRef.current?.querySelector<HTMLElement>(`[data-entry-id="${id}"]`);
      if (bar) {
        bar.scrollIntoView({ block: "nearest", inline: "nearest" });
        target = bar;
      }
    }
    setAnchor(target);
    setSelection({ kind: "entry", id });
  }

  function openEvent(id: string, from: HTMLElement) {
    returnFocus.current = from;
    setAnchor(from);
    setSelection({ kind: "event", id });
  }

  function openDay(day: string, from: HTMLElement) {
    returnFocus.current = from;
    setAnchor(from);
    setSelection({ kind: "day", day });
  }

  // ---- Plan my leave ----
  // Click the first day then the last, or drag across. Bars step back while
  // planning so every day can be picked; leave that overlaps the plan stays
  // bright, so you see who else is off on those days.
  const canPlan = Boolean(planAccess && (planAccess.own || planAccess.others));
  const [planning, setPlanning] = useState(startPlanning && canPlan);
  const [planRange, setPlanRange] = useState<PlanRange | null>(null);
  const [pickingEnd, setPickingEnd] = useState(false);
  const dragFrom = useRef<string | null>(null);
  const dragged = useRef(false);
  useEffect(() => {
    if (!planning) return;
    const stop = () => {
      dragFrom.current = null;
    };
    const escape = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.defaultPrevented) setPlanning(false);
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("keydown", escape);
    };
  }, [planning]);
  function togglePlanning() {
    setSelection(null);
    setPlanning((on) => !on);
  }
  const planDay = {
    down(day: string) {
      dragFrom.current = day;
      dragged.current = false;
    },
    enter(day: string) {
      const from = dragFrom.current;
      if (from === null || (day === from && !dragged.current)) return;
      dragged.current = true;
      setPlanRange(dragPlanRange(from, day));
      setPickingEnd(false);
    },
    click(day: string) {
      if (dragged.current) {
        dragged.current = false;
        return;
      }
      setPlanRange((range) => extendPlanRange(range, day, pickingEnd));
      setPickingEnd((end) => !end);
    },
  };

  const legend = [...new Map(shownEntries.map((e) => [e.leaveTypeName, e.leaveTypeColour])).entries()];
  const anyPending = shownEntries.some((e) => isPendingLeave(e.status));
  const coverDays = isWeek ? days : days.filter((d) => d.startsWith(focusMonth));

  return (
    <div className="space-y-4" data-testid="whos-out-live">
      {/* Teal band (owner pick "A", 10 Dec 2026): title, who is out now, toolbar and today's numbers. */}
      <section aria-label="Today at a glance" className="wo-band grid gap-5 rounded-2xl px-4 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="grid min-w-0 gap-1">
            <span className="wo-band-soft text-[11px] font-semibold tracking-[0.08em] uppercase">People · Leave</span>
            <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight sm:text-[2rem]">Who’s Out</h1>
            <p className="wo-band-soft text-sm">
              {fmtDay(today)} · {liveNow.length === 0 ? "nobody away today" : `${plural(liveNow.length, "person")} away today`}
              {nextGap ? ` · next cover gap ${fmtShort(nextGap.day)}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {liveNow.length > 0 ? (
              <button
                type="button"
                onClick={(ev) => openEntry(liveNow[0].entry.id, ev.currentTarget)}
                className="flex items-center gap-3 rounded-full text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
                aria-label={`On leave now: ${liveNow.map((l) => l.entry.employeeName).join(", ")}`}
              >
                <span className="flex">
                  {liveNow.slice(0, 5).map(({ entry }, index) => (
                    <span key={entry.id} style={colourVar(entry)} className={cn("wo-band-face", index > 0 && "-ml-2.5")}>
                      <Avatar name={entry.employeeName} size="lg" />
                    </span>
                  ))}
                  {liveNow.length > 5 ? (
                    <span className="wo-band-face wo-band-more -ml-2.5 inline-flex size-10 items-center justify-center rounded-full text-xs font-bold">
                      +{liveNow.length - 5}
                    </span>
                  ) : null}
                </span>
                <span className="grid text-[13px] leading-snug">
                  <strong className="font-semibold">On leave now</strong>
                  <span className="wo-band-soft">
                    {shortName(liveNow[0].entry.employeeName)} back {fmtShort(liveNow[0].progress.backOn)}
                  </span>
                </span>
              </button>
            ) : null}
            {actions || canPlan ? (
              <div className="flex flex-wrap items-center gap-2">
                {canPlan ? (
                  <button
                    type="button"
                    onClick={togglePlanning}
                    aria-pressed={planning}
                    data-testid="plan-leave-toggle"
                    className={cn(
                      "wo-band-chip inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold",
                      planning && "wo-band-chip-on",
                    )}
                  >
                    <CalendarRange className="size-3.5" aria-hidden />
                    {planAccess?.own ? "Plan my leave" : "Plan leave"}
                  </button>
                ) : null}
                {actions}
              </div>
            ) : null}
          </div>
        </div>

        {toolbar}

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <Kpi label="Out today" value={String(liveNow.length)} unit={headcount ? `of ${headcount}` : undefined}>
            {headcount ? `${Math.round((liveNow.length / headcount) * 100)}% of the team on screen` : fmtDay(today)}
          </Kpi>
          <Kpi label="Back within a week" value={String(backWithinWeek)}>
            Returning by {fmtDay(weekAhead)}
          </Kpi>
          <Kpi label="Awaiting approval" value={String(awaiting)}>
            Drawn as dashed bars
          </Kpi>
          <Kpi
            label="Next cover gap"
            value={nextGap ? fmtShort(nextGap.day) : anyMinimum ? "None" : "Not set"}
            alert={Boolean(nextGap)}
          >
            {nextGap
              ? `${nextGap.team.name}: ${nextGap.atWork} at work, needs ${nextGap.team.minimumOnDuty}`
              : anyMinimum
                ? "Every team covered for 14 days"
                : "Set “Minimum at work” on each department"}
          </Kpi>
        </div>
      </section>

      {notice}

      {art ? (
        <MonthArt
          art={art}
          focusMonth={focusMonth}
          holidays={holidaysShown ? holidays : {}}
          onHoliday={(day, el) => openDay(day, el)}
        />
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-4">
          <CalendarSwitches
            kinds={availableKinds}
            hidden={hidden}
            onChange={changeHidden}
          />

          {/* Calendar. */}
          <section
            aria-label="Leave calendar"
            className={cn("overflow-hidden rounded-xl border border-border bg-card", planning && "wo-planning")}
            data-planning={planning ? "true" : undefined}
          >
            <div className="overflow-x-auto">
              <div ref={calendarRef} className="min-w-[44rem]">
                <div className="grid grid-cols-7 border-b border-border">
                  {WEEKDAY_LABELS.map((label, index) => (
                    <div
                      key={label}
                      className={cn(
                        "px-3 py-2.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase",
                        index >= 5 && "bg-muted text-foreground/70",
                      )}
                    >
                      {label}
                    </div>
                  ))}
                </div>

                {weeks.map((week) => {
                  const segments = layoutWeekSegments(week, gridItems);
                  const laneLimit = isWeek ? Number.POSITIVE_INFINITY : MONTH_LANES;
                  const shown = segments.filter((s) => s.lane < laneLimit);
                  const lanes = Math.max(
                    isWeek ? 3 : MONTH_LANES,
                    Math.min(laneLimit, shown.reduce((max, s) => Math.max(max, s.lane + 1), 0)),
                  );
                  const hiddenPerDay = week.map(
                    (_, col) =>
                      segments.filter((s) => s.lane >= laneLimit && s.startCol <= col && s.endCol >= col).length,
                  );
                  return (
                    <div
                      key={week[0]}
                      className="relative border-b border-border last:border-b-0"
                      style={{ minHeight: `${2.5 + lanes * 1.75 + 1.5}rem` }}
                    >
                      <div className="absolute inset-0 grid grid-cols-7">
                        {week.map((day, col) => (
                          <DayCell
                            key={day}
                            day={day}
                            col={col}
                            inMonth={isWeek || day.startsWith(focusMonth)}
                            isToday={day === today}
                            holiday={holidaysShown ? holidays[day] : undefined}
                            working={isWorkingDay(day, holidaySet)}
                            out={leaveShown ? peopleOutOn(windowEntries, day).length : 0}
                            worst={worstCover(teams, (t) => teamCover(t, day).level)}
                            hidden={planning ? 0 : hiddenPerDay[col]}
                            onMore={(el) => openDay(day, el)}
                            onHoliday={(el) => openDay(day, el)}
                            plan={
                              planning
                                ? {
                                    inRange: inPlanRange(planRange, day),
                                    edge:
                                      planRange && day === planRange.start
                                        ? "start"
                                        : planRange && day === planRange.end
                                          ? "end"
                                          : null,
                                    ...planDay,
                                  }
                                : undefined
                            }
                          />
                        ))}
                      </div>
                      <div
                        className={cn("pointer-events-none relative grid grid-cols-7 gap-y-1 pt-10", planning && "wo-plan-dim")}
                        style={{ gridAutoRows: "1.5rem" }}
                      >
                        {shown.map((segment) => {
                          const { entry, event } = segment.item;
                          if (event) {
                            return (
                              <EventChip
                                key={event.id}
                                event={event}
                                week={isWeek}
                                column={segment.startCol}
                                lane={segment.lane}
                                selected={selectedId === event.id}
                                dimmed={selectedId !== null && selectedId !== event.id}
                                onOpen={(el) => openEvent(event.id, el)}
                              />
                            );
                          }
                          return (
                            <LeaveBar
                              key={`${entry.id}-${week[0]}`}
                              segment={{ ...segment, item: entry }}
                              week={isWeek}
                              detailed={isWeek || segment.endCol - segment.startCol >= 2}
                              live={isOnLeaveNow(entry, today)}
                              clash={Boolean(
                                planning &&
                                  planRange &&
                                  !pickingEnd &&
                                  entry.startDate <= planRange.end &&
                                  entry.endDate >= planRange.start,
                              )}
                              selected={selectedId === entry.id}
                              dimmed={selectedId !== null && selectedId !== entry.id}
                              onOpen={(el) => openEntry(entry.id, el)}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-3 py-2.5 text-xs text-muted-foreground">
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
              {liveNow.length > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="wo-live-dot size-2.5 rounded-full bg-primary ring-3 ring-primary/25" />
                  Pulsing = on leave now
                </span>
              ) : null}
              <span className="ml-auto">
                {teamEmpty
                  ? "No direct reports found for your position. Try My department or Everyone."
                  : gridItems.length === 0
                    ? windowEntries.length + events.length > 0
                      ? "Nothing to show. Turn on a switch above the calendar."
                      : "Nothing in this period."
                    : "Click an item for a summary. Reasons and medical documents stay private."}
                {essDepartmentOnly ? " Showing your department." : null}
                {restricted && !essDepartmentOnly ? " Showing the people you can see." : null}
              </span>
            </div>
          </section>

          {/* Team cover, day by day. */}
          {teams.length > 0 ? (
            <section aria-label="Team cover by day" className="rounded-xl border border-border bg-card">
              <PanelHeader
                title="Team cover, day by day"
                meta={anyMinimum ? "People out per team, against the minimum each team needs at work" : "People out per team"}
              />
              <div className="overflow-x-auto px-3 py-3">
                <div
                  className="grid gap-[3px] text-[11px]"
                  style={{
                    gridTemplateColumns: `8rem repeat(${coverDays.length}, minmax(1.25rem, 1fr))`,
                    minWidth: `${8 + coverDays.length * 1.5}rem`,
                  }}
                >
                  <div />
                  {coverDays.map((day) => (
                    <div
                      key={day}
                      className={cn(
                        "text-center text-[10px] tabular-nums text-muted-foreground",
                        day === today && "font-bold text-primary",
                      )}
                    >
                      {Number(day.slice(8))}
                    </div>
                  ))}
                  {teams.map((team) => (
                    <CoverRow
                      key={team.id}
                      team={team}
                      days={coverDays}
                      today={today}
                      holidays={holidays}
                      holidaySet={holidaySet}
                      cover={(day) => teamCover(team, day)}
                    />
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 pb-3 text-xs text-muted-foreground">
                <LegendCell className={COVER_STYLES.covered} label="Covered" />
                {anyMinimum ? <LegendCell className={COVER_STYLES.atMinimum} label="At minimum" /> : null}
                <LegendCell className={COVER_STYLES.below} label={anyMinimum ? "Below minimum" : "Everyone out"} />
                <LegendCell className="wo-hatch" label="Weekend or holiday" />
              </div>
            </section>
          ) : null}
        </div>

        {/* Side panels. */}
        <aside className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
          {planning && planAccess ? (
            <div className="md:col-span-2 xl:col-span-1">
              <LeavePlanner
                access={planAccess}
                viewerEmployeeId={viewerEmployeeId}
                range={planRange}
                pickingEnd={pickingEnd}
                onClearRange={() => {
                  setPlanRange(null);
                  setPickingEnd(false);
                }}
                onPickRange={(next) => {
                  setPlanRange(next);
                  setPickingEnd(false);
                }}
                onClose={() => setPlanning(false)}
                teams={teams}
                entries={entries}
                holidays={holidays}
                windowFrom={from}
                windowTo={to}
                today={today}
              />
            </div>
          ) : null}
          <section aria-label="On leave now" className="rounded-xl border border-border bg-card">
            <PanelHeader title="On leave now" meta={`${plural(liveNow.length, "person")} · ${fmtDay(today)}`} />
            {liveNow.length === 0 ? (
              art ? (
                <div className="grid gap-2 px-4 py-4" data-testid="whos-out-quiet">
                  <CalendarArt index={art} slot={QUIET_SLOT} className="h-20 rounded-lg" />
                  <p className="text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">Everyone’s in today.</span> Nobody is on leave today.
                  </p>
                </div>
              ) : (
                <p className="px-4 py-4 text-sm text-muted-foreground">Nobody is on leave today.</p>
              )
            ) : (
              <ul className="p-1.5">
                {liveNow.map(({ entry, progress }) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={(ev) => openEntry(entry.id, ev.currentTarget)}
                      style={colourVar(entry)}
                      className="grid w-full grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 rounded-lg p-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <Avatar name={entry.employeeName} size="md" live />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{entry.employeeName}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {entry.departmentName ? `${entry.departmentName} · ` : ""}
                          {entry.leaveTypeName}
                        </span>
                      </span>
                      <span className="text-right text-[11px] font-semibold whitespace-nowrap tabular-nums">
                        Back {fmtShort(progress.backOn)}
                        <span className="block font-medium text-muted-foreground">
                          {progress.left === 0 ? "last day today" : `${plural(progress.left, "working day")} left`}
                        </span>
                      </span>
                      <span
                        className="col-start-2 col-end-4 h-1.5 overflow-hidden rounded-full bg-muted"
                        title={`Day ${progress.used} of ${progress.total}`}
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${progress.total ? Math.round((progress.used / progress.total) * 100) : 100}%`,
                            background: "var(--wo-c)",
                          }}
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {teams.length > 0 ? (
            <section aria-label="Teams today" className="rounded-xl border border-border bg-card">
              <PanelHeader title="Teams today" meta={anyMinimum ? "Seats before the line are the minimum" : undefined} />
              <div className="grid gap-3.5 px-4 py-3">
                {teams.map((team) => (
                  <TeamToday key={team.id} team={team} cover={teamCover(team, today)} />
                ))}
              </div>
            </section>
          ) : null}

          <section aria-label="Starting soon" className="rounded-xl border border-border bg-card">
            <PanelHeader title="Starting in the next 14 days" />
            {upcoming.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">No leave starts in the next two weeks.</p>
            ) : (
              <ul className="grid gap-1 p-1.5">
                {upcoming.map((entry) => {
                  const progress = leaveProgress(entry, today, holidaySet);
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={(ev) => openEntry(entry.id, ev.currentTarget)}
                        className="grid w-full grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2.5 rounded-lg p-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <span className="rounded-lg border border-border py-1 text-center text-[10px] leading-tight font-semibold text-muted-foreground uppercase">
                          {shortDate.formatToParts(parseIsoDay(entry.startDate)).find((p) => p.type === "month")?.value}
                          <span className="block text-[15px] text-foreground tabular-nums">
                            {Number(entry.startDate.slice(8))}
                          </span>
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
                            {entry.employeeName}
                            {isPendingLeave(entry.status) ? (
                              <span className="rounded-full bg-warning-bg px-1.5 text-[10px] font-semibold text-warning-ink">
                                pending
                              </span>
                            ) : null}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {entry.departmentName ? `${entry.departmentName} · ` : ""}
                            {plural(progress.total, "working day")} · back {fmtShort(progress.backOn)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <Popover.Root
        open={selection !== null && anchor !== null}
        onOpenChange={(open) => {
          if (!open) setSelection(null);
        }}
      >
        <Popover.Portal>
          <Popover.Positioner
            anchor={anchor}
            side="bottom"
            align="center"
            sideOffset={8}
            collisionPadding={12}
            className="z-50"
          >
            <Popover.Popup
              finalFocus={returnFocus}
              className="w-80 max-w-[calc(100vw-1.5rem)] origin-[var(--transform-origin)] rounded-xl border border-border bg-popover text-popover-foreground shadow-[var(--shadow-3)] outline-none transition-[opacity,transform] duration-150 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0"
            >
              {selection?.kind === "entry" && byId.get(selection.id) ? (
                <EntrySummary
                  entry={byId.get(selection.id)!}
                  today={today}
                  holidaySet={holidaySet}
                  team={teams.find((t) => t.id === teamOf.get(byId.get(selection.id)!.employeeId))}
                  teamCoverToday={(t) => teamCover(t, today)}
                  coverAway={isCoverAway(byId.get(selection.id)!, entries)}
                />
              ) : selectedEvent ? (
                <EventSummary event={selectedEvent} />
              ) : selection?.kind === "day" ? (
                <DaySummary
                  day={selection.day}
                  holiday={holidaysShown ? holidays[selection.day] : undefined}
                  art={art}
                  entries={shownEntries.filter((e) => e.startDate <= selection.day && e.endDate >= selection.day)}
                  events={shownEvents.filter((e) => e.startDate === selection.day)}
                  onPick={(id) => setSelection({ kind: "entry", id })}
                  onPickEvent={(id) => setSelection({ kind: "event", id })}
                />
              ) : null}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

/** The named cover has approved leave overlapping this request's dates. */
function isCoverAway(entry: LeaveCalendarEntry, entries: LeaveCalendarEntry[]): boolean {
  if (!entry.coverEmployeeId) return false;
  return entries.some(
    (other) =>
      other.employeeId === entry.coverEmployeeId &&
      !isPendingLeave(other.status) &&
      other.startDate <= entry.endDate &&
      other.endDate >= entry.startDate,
  );
}

function worstCover(teams: LeaveCalendarTeam[], level: (team: LeaveCalendarTeam) => CoverLevel): CoverLevel {
  let worst: CoverLevel = "covered";
  for (const team of teams) {
    if (team.minimumOnDuty === null) continue;
    const l = level(team);
    if (l === "below") return "below";
    if (l === "atMinimum") worst = "atMinimum";
  }
  return worst;
}

function Kpi({
  label,
  value,
  unit,
  alert,
  children,
}: {
  label: string;
  value: string;
  unit?: string;
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("wo-band-tile grid min-w-0 gap-0.5 rounded-xl px-4 py-3", alert && "wo-band-tile-alert")}>
      <span className="wo-band-soft text-[11px] font-semibold tracking-wide uppercase">{label}</span>
      <span className="flex items-baseline gap-1.5 font-heading text-[1.75rem] leading-tight font-bold tabular-nums">
        {value}
        {unit ? <span className="wo-band-soft text-xs font-medium">{unit}</span> : null}
      </span>
      <span className="wo-band-soft truncate text-xs">{children}</span>
    </div>
  );
}

function PanelHeader({ title, meta }: { title: string; meta?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3">
      <h3 className="text-[0.9375rem] font-semibold text-heading">{title}</h3>
      {meta ? <span className="text-xs text-muted-foreground">{meta}</span> : null}
    </div>
  );
}

function Avatar({ name, size, live }: { name: string; size: "sm" | "md" | "lg"; live?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "wo-avatar relative inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white",
        size === "sm" && "size-4 text-[9px]",
        size === "md" && "size-9 text-xs",
        size === "lg" && "size-10 text-[13px]",
      )}
      style={{ background: "var(--wo-c)" }}
    >
      {initials(name)}
      {live && size !== "sm" ? (
        <span className="wo-live-dot absolute -right-px -bottom-px size-2.5 rounded-full border-2 border-card bg-success" />
      ) : null}
    </span>
  );
}

function DayCell({
  day,
  col,
  inMonth,
  isToday,
  holiday,
  working,
  out,
  worst,
  hidden,
  onMore,
  onHoliday,
  plan,
}: {
  plan?: {
    inRange: boolean;
    edge: "start" | "end" | null;
    down: (day: string) => void;
    enter: (day: string) => void;
    click: (day: string) => void;
  };
  day: string;
  col: number;
  inMonth: boolean;
  isToday: boolean;
  holiday: string | undefined;
  working: boolean;
  out: number;
  worst: CoverLevel;
  hidden: number;
  onMore: (el: HTMLElement) => void;
  onHoliday: (el: HTMLElement) => void;
}) {
  return (
    <div
      className={cn(
        "relative flex min-w-0 flex-col border-r border-border/60 px-2 pt-2 last:border-r-0",
        col >= 5 && !holiday && "wo-dayoff",
        isToday && !holiday && "bg-tint/60",
        holiday && "wo-holiday",
        plan?.inRange && "wo-plan-day",
        plan?.edge && "wo-plan-edge",
      )}
      data-holiday={holiday ? "true" : undefined}
      data-plan-day={plan?.inRange ? "true" : undefined}
    >
      {plan ? (
        <button
          type="button"
          className="wo-plan-hit absolute inset-0 z-10"
          aria-label={`${fmtDay(day)}${holiday ? `, ${holiday}` : ""}${working ? "" : ", not a working day"}`}
          aria-pressed={plan.inRange}
          data-day={day}
          onPointerDown={(ev) => {
            if (ev.button === 0) plan.down(day);
          }}
          onPointerEnter={() => plan.enter(day)}
          onClick={() => plan.click(day)}
        />
      ) : null}
      <div className="flex items-center justify-between gap-1">
        <span className="flex min-w-0 items-center gap-1">
          <span
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums",
              isToday && "bg-primary font-semibold text-primary-foreground",
              !isToday && holiday && "bg-warning font-semibold text-warning-foreground",
              !isToday && !holiday && !inMonth && "text-muted-foreground/50",
            )}
            aria-current={isToday ? "date" : undefined}
          >
            {Number(day.slice(8, 10))}
          </span>
        </span>
        {working && out > 0 ? (
          <span
            className={cn(
              "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
              worst === "below"
                ? "bg-destructive-bg text-destructive"
                : worst === "atMinimum"
                  ? "bg-warning-bg text-warning-ink"
                  : "bg-muted text-muted-foreground",
            )}
            title={
              worst === "below"
                ? `${out} out · a team is below its minimum`
                : worst === "atMinimum"
                  ? `${out} out · a team is at its minimum`
                  : `${out} out`
            }
          >
            {out} out
          </span>
        ) : null}
      </div>
      {holiday ? (
        <button
          type="button"
          onClick={(ev) => onHoliday(ev.currentTarget)}
          className="mt-auto mb-1.5 line-clamp-2 self-start rounded text-left text-[11px] leading-tight font-semibold text-warning-ink hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          title={holiday}
          data-testid="whos-out-holiday-name"
        >
          {holiday}
        </button>
      ) : null}
      {hidden > 0 ? (
        <button
          type="button"
          onClick={(ev) => onMore(ev.currentTarget)}
          className={cn(!holiday && "mt-auto", "mb-1 self-start rounded px-1 text-[11px] font-medium text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-ring")}
        >
          +{hidden} more
        </button>
      ) : null}
    </div>
  );
}

function LeaveBar({
  segment,
  week,
  detailed,
  live,
  clash = false,
  selected,
  dimmed,
  onOpen,
}: {
  segment: WeekSegment<LeaveCalendarEntry>;
  week: boolean;
  detailed: boolean;
  live: boolean;
  /** Planning: this leave overlaps the days being planned, so it stays bright. */
  clash?: boolean;
  selected: boolean;
  dimmed: boolean;
  onOpen: (el: HTMLElement) => void;
}) {
  const entry = segment.item;
  const pending = isPendingLeave(entry.status);
  const label = `${entry.employeeName}, ${entry.leaveTypeName}, ${fmtShort(entry.startDate)} to ${fmtShort(entry.endDate)}${
    live ? ", on leave now" : pending ? ", awaiting approval" : ""
  }`;
  return (
    <button
      type="button"
      data-testid="whos-out-bar"
      data-entry-id={entry.id}
      data-live={live ? "true" : undefined}
      data-plan-clash={clash ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-dimmed={dimmed ? "true" : undefined}
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      onClick={(ev) => onOpen(ev.currentTarget)}
      className={cn(
        "wo-bar pointer-events-auto flex h-6 min-w-0 cursor-pointer items-center gap-1.5 px-1.5 text-left text-xs leading-none",
        segment.startsHere ? "ml-1 rounded-l-full" : "-ml-px",
        segment.endsHere ? "mr-1 rounded-r-full" : "-mr-px",
        pending && "border border-dashed",
      )}
      style={{
        ...colourVar(entry),
        gridColumn: `${segment.startCol + 1} / ${segment.endCol + 2}`,
        gridRow: segment.lane + 1,
        backgroundColor: pending
          ? "color-mix(in srgb, var(--wo-c) 7%, var(--card))"
          : "color-mix(in srgb, var(--wo-c) 16%, var(--card))",
        borderColor: pending ? "var(--wo-c)" : undefined,
        color: "color-mix(in srgb, var(--wo-c) 70%, var(--foreground))",
      }}
    >
      {segment.startsHere || segment.startCol === 0 ? (
        <>
          <Avatar name={entry.employeeName} size="sm" />
          <span className="truncate font-semibold">{week ? entry.employeeName : shortName(entry.employeeName)}</span>
          {detailed ? <span className="truncate opacity-75">· {entry.leaveTypeName}</span> : null}
        </>
      ) : null}
    </button>
  );
}

/** One switch per kind of item the viewer may see on the calendar. */
function CalendarSwitches({
  kinds,
  hidden,
  onChange,
}: {
  kinds: CalendarKind[];
  hidden: readonly CalendarKind[];
  onChange: (hidden: readonly CalendarKind[]) => void;
}) {
  const allOn = kinds.every((kind) => !hidden.includes(kind));
  const allOff = kinds.every((kind) => hidden.includes(kind));
  const textButton =
    "rounded px-1.5 py-1 text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:text-muted-foreground disabled:no-underline";
  return (
    <section
      aria-label="Show on calendar"
      data-testid="calendar-switches"
      className="rounded-xl border border-border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[0.9375rem] font-semibold text-heading">Show on calendar</h3>
        <div className="flex items-center gap-1">
          <button type="button" className={textButton} disabled={allOn} onClick={() => onChange([])}>
            Show all
          </button>
          <button type="button" className={textButton} disabled={allOff} onClick={() => onChange(kinds)}>
            Hide all
          </button>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
        {kinds.map((kind) => {
          const on = !hidden.includes(kind);
          return (
            <button
              key={kind}
              type="button"
              role="switch"
              aria-checked={on}
              data-testid={`calendar-switch-${kind}`}
              onClick={() => onChange(on ? [...hidden, kind] : hidden.filter((other) => other !== kind))}
              style={kindVar(kind)}
              className="inline-flex min-h-8 items-center gap-2 rounded text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span
                aria-hidden
                className={cn(
                  "inline-flex h-4 w-7 shrink-0 items-center rounded-full border p-px transition-colors",
                  on ? "border-transparent bg-[var(--wo-c)]" : "border-muted-foreground/60 bg-muted",
                )}
              >
                <span
                  className={cn(
                    "size-3 rounded-full transition-transform motion-reduce:transition-none",
                    on ? "translate-x-3 bg-white" : "bg-muted-foreground",
                  )}
                />
              </span>
              <span className={on ? "font-medium" : "text-muted-foreground"}>{CALENDAR_KIND_LABELS[kind]}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** A birthday, probation ending or other one-day item: squarer than a leave bar, with an icon. */
function EventChip({
  event,
  week,
  column,
  lane,
  selected,
  dimmed,
  onOpen,
}: {
  event: CalendarEvent;
  week: boolean;
  column: number;
  lane: number;
  selected: boolean;
  dimmed: boolean;
  onOpen: (el: HTMLElement) => void;
}) {
  const Icon = EVENT_ICONS[event.kind];
  const label = `${event.title}, ${fmtShort(event.startDate)}`;
  // Month cells are narrow: "Ann L.", as on the leave bars. Tasks and pay periods keep their own text.
  const isPerson = event.kind !== "task" && event.kind !== "payroll";
  const text = isPerson && !week ? shortName(event.label) : event.label;
  return (
    <button
      type="button"
      data-testid="calendar-event"
      data-kind={event.kind}
      data-selected={selected ? "true" : undefined}
      data-dimmed={dimmed ? "true" : undefined}
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      onClick={(ev) => onOpen(ev.currentTarget)}
      className="wo-bar pointer-events-auto mx-1 flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md border px-1.5 text-left text-xs leading-none"
      style={{
        ...kindVar(event.kind),
        gridColumn: column + 1,
        gridRow: lane + 1,
        backgroundColor: "var(--card)",
        borderColor: "color-mix(in srgb, var(--wo-c) 45%, var(--card))",
        color: "color-mix(in srgb, var(--wo-c) 70%, var(--foreground))",
      }}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate leading-normal font-medium">{text}</span>
    </button>
  );
}

function EventBadge({ kind }: { kind: CalendarEventKind }) {
  const Icon = EVENT_ICONS[kind];
  return (
    <span
      aria-hidden
      style={kindVar(kind)}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--wo-c)_14%,var(--card))] text-[color-mix(in_srgb,var(--wo-c)_70%,var(--foreground))]"
    >
      <Icon className="size-4" />
    </span>
  );
}

const EVENT_LINK_LABELS: Record<CalendarEventKind, string> = {
  birthday: "Open person",
  anniversary: "Open person",
  starter: "Open person",
  leaver: "Open person",
  probation: "Open contract",
  contract: "Open contract",
  task: "Open tasks",
  payroll: "Open pay run",
};

function EventSummary({ event }: { event: CalendarEvent }) {
  return (
    <div>
      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] gap-2.5 px-3.5 py-3.5">
        <EventBadge kind={event.kind} />
        <div className="min-w-0">
          <Popover.Title className="text-[15px] leading-snug font-semibold">{event.title}</Popover.Title>
          <p className="text-xs text-muted-foreground">{fmtDay(event.startDate)}</p>
          {event.detail && event.kind !== "birthday" ? <p className="mt-1 text-[13px]">{event.detail}</p> : null}
        </div>
        <Popover.Close
          aria-label="Close summary"
          className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <X className="size-4" aria-hidden />
        </Popover.Close>
      </div>
      <div className="flex justify-end border-t border-border px-3.5 py-2.5">
        <Link
          href={event.href}
          className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
        >
          {EVENT_LINK_LABELS[event.kind]}
        </Link>
      </div>
    </div>
  );
}

function CoverRow({
  team,
  days,
  today,
  holidays,
  holidaySet,
  cover,
}: {
  team: LeaveCalendarTeam;
  days: string[];
  today: string;
  holidays: Record<string, string>;
  holidaySet: ReadonlySet<string>;
  cover: (day: string) => { out: LeaveCalendarEntry[]; atWork: number; level: CoverLevel };
}) {
  return (
    <>
      <div className="flex min-w-0 items-center truncate pr-2 text-xs font-semibold" title={team.name}>
        {team.name}
      </div>
      {days.map((day) => {
        if (!isWorkingDay(day, holidaySet)) {
          return <div key={day} className="wo-hatch h-[22px] rounded" title={holidays[day] ?? "Weekend"} />;
        }
        const c = cover(day);
        const minimum = team.minimumOnDuty === null ? "" : ` (needs ${team.minimumOnDuty})`;
        const names = c.out.map((e) => e.employeeName).join(", ");
        return (
          <div
            key={day}
            title={`${fmtDay(day)} · ${team.name}: ${c.atWork} of ${team.members.length} at work${minimum}${names ? `\nOut: ${names}` : ""}`}
            className={cn(
              "flex h-[22px] items-center justify-center rounded text-[10px] font-semibold tabular-nums",
              c.out.length === 0 && c.level === "covered" ? "bg-muted text-muted-foreground" : COVER_STYLES[c.level],
              day === today && "outline-2 outline-offset-1 outline-primary",
            )}
          >
            {c.out.length || ""}
          </div>
        );
      })}
    </>
  );
}

function LegendCell({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("h-3.5 w-[18px] rounded", className)} />
      {label}
    </span>
  );
}

function TeamToday({
  team,
  cover,
}: {
  team: LeaveCalendarTeam;
  cover: { out: LeaveCalendarEntry[]; atWork: number; level: CoverLevel };
}) {
  const outById = new Map(cover.out.map((e) => [e.employeeId, e]));
  const ordered = [
    ...team.members.filter((m) => !outById.has(m.id)),
    ...team.members.filter((m) => outById.has(m.id)),
  ];
  const seats = ordered.slice(0, MAX_SEATS);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate font-semibold">{team.name}</span>
        {team.minimumOnDuty !== null || cover.level === "below" ? (
          <span className={cn("shrink-0 rounded-full px-2 text-[11px] font-semibold", COVER_STYLES[cover.level])}>
            {team.minimumOnDuty === null && cover.level === "below" ? "Everyone out" : COVER_LABELS[cover.level]}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-[3px]">
        {seats.map((member, index) => {
          const entry = outById.get(member.id);
          const boundary = team.minimumOnDuty !== null && index === team.minimumOnDuty - 1 && index < seats.length - 1;
          return (
            <span
              key={member.id}
              title={entry ? `${member.name}: ${entry.leaveTypeName}` : `${member.name}: at work`}
              style={entry ? colourVar(entry) : undefined}
              className={cn(
                "inline-flex size-[22px] items-center justify-center rounded-md border text-[8.5px] font-bold",
                entry
                  ? "wo-seat-out border-[color-mix(in_srgb,var(--wo-c)_45%,transparent)] bg-[color-mix(in_srgb,var(--wo-c)_18%,var(--card))] text-[color-mix(in_srgb,var(--wo-c)_70%,var(--foreground))]"
                  : "border-border bg-muted text-muted-foreground",
                boundary && "mr-2.5 shadow-[5px_0_0_-3px_var(--border-strong)]",
              )}
            >
              {initials(member.name)}
            </span>
          );
        })}
        {ordered.length > seats.length ? (
          <span className="inline-flex h-[22px] items-center px-1 text-[11px] font-semibold text-muted-foreground">
            +{ordered.length - seats.length}
          </span>
        ) : null}
      </div>
      <span className="text-[11.5px] text-muted-foreground">
        {cover.atWork} of {team.members.length} at work
        {team.minimumOnDuty !== null ? ` · needs ${team.minimumOnDuty}` : " · minimum not set"}
      </span>
    </div>
  );
}

function EntrySummary({
  entry,
  today,
  holidaySet,
  team,
  teamCoverToday,
  coverAway = false,
}: {
  entry: LeaveCalendarEntry;
  today: string;
  holidaySet: ReadonlySet<string>;
  team: LeaveCalendarTeam | undefined;
  teamCoverToday: (team: LeaveCalendarTeam) => { atWork: number };
  /** The covering colleague has approved leave overlapping these dates. */
  coverAway?: boolean;
}) {
  const phase = leavePhase(entry, today);
  const progress = leaveProgress(entry, today, holidaySet);
  const isSick = entry.leaveTypeCategory === "SICK";
  return (
    <div style={colourVar(entry)}>
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-2.5 rounded-t-xl border-b border-border bg-[linear-gradient(180deg,color-mix(in_srgb,var(--wo-c)_10%,var(--popover)),var(--popover))] px-3.5 pt-3.5 pb-2.5">
        <Avatar name={entry.employeeName} size="lg" />
        <div className="min-w-0">
          <Popover.Title className="truncate text-[15px] font-semibold">{entry.employeeName}</Popover.Title>
          <p className="truncate text-xs text-muted-foreground">
            {[entry.positionTitle, entry.departmentName].filter(Boolean).join(" · ") || "—"}
          </p>
          <span
            className={cn(
              "mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
              PHASE_STYLE[phase],
            )}
          >
            {phase === "live" ? <span aria-hidden className="wo-live-dot size-1.5 rounded-full bg-current" /> : null}
            {PHASE_LABEL[phase](entry)}
          </span>
        </div>
        <Popover.Close
          aria-label="Close summary"
          className="inline-flex size-7 items-center justify-center self-start rounded-full text-muted-foreground hover:bg-muted"
        >
          <X className="size-4" aria-hidden />
        </Popover.Close>
      </div>
      <div className="grid gap-2.5 px-3.5 py-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          {entry.limited ? null : (
            <>
              <dt className="text-muted-foreground">Leave type</dt>
              <dd className="text-right font-medium">{entry.leaveTypeName}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Dates</dt>
          <dd className="text-right font-medium tabular-nums">
            {entry.startDate === entry.endDate
              ? fmtDay(entry.startDate)
              : `${fmtDay(entry.startDate)} – ${fmtDay(entry.endDate)}`}
          </dd>
          <dt className="text-muted-foreground">Length</dt>
          <dd className="text-right font-medium tabular-nums">{plural(progress.total, "working day")}</dd>
          <dt className="text-muted-foreground">Back at work</dt>
          <dd className="text-right font-medium tabular-nums">{fmtDay(progress.backOn)}</dd>
          {entry.limited ? null : (
            <>
              <dt className="text-muted-foreground">Covering</dt>
              <dd className="truncate text-right font-medium" data-testid="whos-out-cover">
                {entry.coverName ?? <span className="font-normal text-muted-foreground">No one named</span>}
              </dd>
            </>
          )}
          {entry.decidedByName ? (
            <>
              <dt className="text-muted-foreground">Approved by</dt>
              <dd className="truncate text-right font-medium">{entry.decidedByName}</dd>
            </>
          ) : null}
        </dl>
        {phase === "live" ? (
          <div className="grid gap-1">
            <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
              <span>
                Day {progress.used} of {progress.total}
              </span>
              <span>{progress.left} left</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${progress.total ? Math.round((progress.used / progress.total) * 100) : 100}%`,
                  background: "var(--wo-c)",
                }}
              />
            </div>
          </div>
        ) : null}
        {phase === "live" && team ? (
          <p className="text-xs text-muted-foreground">
            {team.name} today: {teamCoverToday(team).atWork} of {team.members.length} at work
            {team.minimumOnDuty !== null ? `, needs ${team.minimumOnDuty}` : ""}.
          </p>
        ) : null}
        {coverAway ? (
          <p className="rounded-md bg-warning-bg px-2 py-1 text-xs font-medium text-warning-ink">
            {entry.coverName} is also on leave during some of these dates.
          </p>
        ) : null}
        {isSick ? <p className="text-xs text-muted-foreground">Reason and medical notes are private to HR.</p> : null}
        {entry.limited ? (
          <p className="text-xs text-muted-foreground" data-testid="whos-out-limited">
            Names and dates only. Ask HR or their manager for details.
          </p>
        ) : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-3.5 py-2.5">
        <Popover.Close className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-xs font-medium hover:bg-muted">
          Close
        </Popover.Close>
        {entry.limited ? null : (
          <Link
            href={`/people/leave/${entry.id}`}
            className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
          >
            {phase === "pending" ? "Review request" : "Open request"}
          </Link>
        )}
      </div>
    </div>
  );
}

function DaySummary({
  day,
  holiday,
  art,
  entries,
  events,
  onPick,
  onPickEvent,
}: {
  day: string;
  /** The public holiday on this day, if any. */
  holiday?: string;
  art: CalendarArtIndex | null;
  entries: LeaveCalendarEntry[];
  events: CalendarEvent[];
  onPick: (id: string) => void;
  onPickEvent: (id: string) => void;
}) {
  return (
    <div data-testid={holiday ? "whos-out-holiday-card" : undefined}>
      {holiday && art ? (
        <CalendarArt index={art} slot={`holiday-${holidayArtKey(holiday)}`} className="h-28 rounded-t-xl" />
      ) : null}
      <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-3">
        <div className="min-w-0">
          <Popover.Title className="text-[15px] font-semibold">{holiday ?? fmtDay(day)}</Popover.Title>
          <p className="text-xs text-muted-foreground">
            {[
              holiday ? `${fmtDay(day)} · public holiday, not a working day` : null,
              entries.length > 0 ? `${plural(entries.length, "person")} off` : null,
              events.length > 0 ? plural(events.length, "event") : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Popover.Close
          aria-label="Close"
          className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <X className="size-4" aria-hidden />
        </Popover.Close>
      </div>
      {holiday && entries.length + events.length === 0 ? (
        <p className="px-3.5 py-3 text-xs text-muted-foreground">Leave doesn’t count it as a day off taken.</p>
      ) : null}
      <ul className={cn("grid max-h-80 gap-0.5 overflow-y-auto p-1.5", entries.length + events.length === 0 && "hidden")}>
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              style={colourVar(entry)}
              onClick={() => onPick(entry.id)}
              className="grid w-full grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2.5 rounded-lg p-2 text-left hover:bg-muted"
            >
              <Avatar name={entry.employeeName} size="md" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{entry.employeeName}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {entry.leaveTypeName}
                  {isPendingLeave(entry.status) ? " · awaiting approval" : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
        {events.map((event) => (
          <li key={event.id}>
            <button
              type="button"
              onClick={() => onPickEvent(event.id)}
              className="grid w-full grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2.5 rounded-lg p-2 text-left hover:bg-muted"
            >
              <EventBadge kind={event.kind} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{event.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{event.detail}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const monthTitle = new Intl.DateTimeFormat("en-TT", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * The picture for the month on screen, above the calendar, with the month's
 * public holidays as links to their cards.
 */
function MonthArt({
  art,
  focusMonth,
  holidays,
  onHoliday,
}: {
  art: CalendarArtIndex;
  focusMonth: string;
  holidays: Record<string, string>;
  onHoliday: (day: string, el: HTMLElement) => void;
}) {
  const inMonth = Object.entries(holidays)
    .filter(([day]) => day.startsWith(focusMonth))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return (
    <section aria-label="Month picture" className="relative" data-testid="whos-out-month-art">
      <CalendarArt index={art} slot={monthSlot(Number(focusMonth.slice(5, 7)))} className="h-20 rounded-xl border border-border sm:h-24" />
      <div className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs shadow-[var(--shadow-1)]">
        <span className="font-semibold text-foreground">
          {monthTitle.format(new Date(`${focusMonth}-01T00:00:00.000Z`))}
        </span>
        {inMonth.length === 0 ? (
          <span className="text-muted-foreground">No public holidays this month</span>
        ) : (
          inMonth.map(([day, name]) => (
            <button
              key={day}
              type="button"
              onClick={(ev) => onHoliday(day, ev.currentTarget)}
              className="rounded font-medium text-warning-ink hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {name} · {Number(day.slice(8, 10))}
            </button>
          ))
        )}
      </div>
    </section>
  );
}
