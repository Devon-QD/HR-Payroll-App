/**
 * Plan my leave on Who's Out: the date range being picked and what it would
 * do to the person's team. Client-safe; the server checks everything again
 * when the request is sent.
 */
import {
  addIsoDays,
  coverLevel,
  isPendingLeave,
  isWorkingDay,
  peopleOutOn,
  type CoverLevel,
} from "@/src/modules/hr/lib/whos-out-live";

export type PlanRange = { start: string; end: string };

/** The range after a day is clicked: first click starts it, the next ends it (either way round). */
export function extendPlanRange(range: PlanRange | null, day: string, pickingEnd: boolean): PlanRange {
  if (!range || !pickingEnd) return { start: day, end: day };
  return day < range.start ? { start: day, end: range.start } : { start: range.start, end: day };
}

/** The range while dragging from `from` over `over`. */
export function dragPlanRange(from: string, over: string): PlanRange {
  return from <= over ? { start: from, end: over } : { start: over, end: from };
}

export function inPlanRange(range: PlanRange | null, day: string): boolean {
  return range != null && range.start <= day && range.end >= day;
}

type Span = { startDate: string; endDate: string; status: string; employeeId: string; employeeName: string };
type Team = { id: string; name: string; minimumOnDuty: number | null; members: { id: string; name: string }[] };

export type PlanCoverDay = { day: string; atWork: number; level: CoverLevel };

export type PlanCover = {
  team: { id: string; name: string; minimumOnDuty: number | null; headcount: number } | null;
  /** Working days where the team would fall below its minimum. */
  below: PlanCoverDay[];
  /** Working days where the team would be exactly at its minimum. */
  atMinimum: PlanCoverDay[];
  /** Teammates already off on some of these days: approved, then awaiting approval. */
  alsoOut: { employeeId: string; name: string; pending: boolean; from: string; to: string }[];
};

/**
 * How the team would stand on each working day of the plan if this person
 * were away too. Approved leave counts against cover; leave still awaiting
 * approval is listed but not counted, the same as the calendar.
 */
export function planCover(input: {
  employeeId: string;
  range: PlanRange;
  teams: readonly Team[];
  entries: readonly Span[];
  holidays: ReadonlySet<string>;
}): PlanCover {
  const team = input.teams.find((t) => t.members.some((m) => m.id === input.employeeId)) ?? null;
  if (!team) return { team: null, below: [], atMinimum: [], alsoOut: [] };

  const memberIds = new Set(team.members.map((m) => m.id));
  const teamEntries = input.entries.filter(
    (e) => memberIds.has(e.employeeId) && e.employeeId !== input.employeeId,
  );
  const below: PlanCoverDay[] = [];
  const atMinimum: PlanCoverDay[] = [];
  for (let day = input.range.start; day <= input.range.end; day = addIsoDays(day, 1)) {
    if (!isWorkingDay(day, input.holidays)) continue;
    const out = peopleOutOn(teamEntries, day).length + 1;
    const level = coverLevel({ headcount: team.members.length, out, minimumOnDuty: team.minimumOnDuty });
    const atWork = Math.max(0, team.members.length - out);
    if (level === "below") below.push({ day, atWork, level });
    else if (level === "atMinimum") atMinimum.push({ day, atWork, level });
  }

  const alsoOut = new Map<string, PlanCover["alsoOut"][number]>();
  for (const e of teamEntries) {
    if (e.startDate > input.range.end || e.endDate < input.range.start) continue;
    const pending = isPendingLeave(e.status);
    const from = e.startDate < input.range.start ? input.range.start : e.startDate;
    const to = e.endDate > input.range.end ? input.range.end : e.endDate;
    const seen = alsoOut.get(e.employeeId);
    if (!seen) alsoOut.set(e.employeeId, { employeeId: e.employeeId, name: e.employeeName, pending, from, to });
    else {
      seen.pending = seen.pending && pending;
      if (from < seen.from) seen.from = from;
      if (to > seen.to) seen.to = to;
    }
  }

  return {
    team: { id: team.id, name: team.name, minimumOnDuty: team.minimumOnDuty, headcount: team.members.length },
    below,
    atMinimum,
    alsoOut: [...alsoOut.values()].sort((a, b) => Number(a.pending) - Number(b.pending) || (a.from < b.from ? -1 : 1)),
  };
}
