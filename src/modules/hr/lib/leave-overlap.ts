/**
 * Who else is away around a request, and how much of that one officer may
 * read. Counts are for the whole department; names follow the Who's Out
 * visibility setting. Pure and safe in the browser.
 */
import { entryVisibility, type CalendarVisibilityDecision } from "@/src/modules/hr/lib/leave-calendar-visibility";

export type OverlapRow = { id: string; employeeId: string; employeeName: string; leaveTypeName: string; startDate: string; endDate: string; status: string; coverEmployeeId: string | null };

export type OverlapPerson = {
  id: string;
  employeeName: string;
  /** Null when the viewer may see only that the person is away. */
  leaveTypeName: string | null;
  startDate: string;
  endDate: string;
  /** Asked for, not agreed yet. */
  waiting: boolean;
  awayNow: boolean;
  /** The days in common with the period. Null = none (away now, back before it starts). */
  overlap: { from: string; to: string; days: number } | null;
};

export type OverlapStaffing = { headcount: number; minimum: number | null; mostAway: number; worstDay: string | null; belowMinimum: boolean };

export type LeaveOverlap = {
  from: string;
  to: string;
  department: string | null;
  staffing: OverlapStaffing | null;
  /** People the viewer may see by name: away now, or away on any of the same days. */
  people: OverlapPerson[];
  /** Others in the department who are away on the same days, whom the viewer may not see by name. */
  unnamed: number;
};

const AGREED = new Set(["APPROVED", "RECEIVED"]);
const day = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00.000Z`) / 86_400_000);

export function daysInCommon(a: { from: string; to: string }, b: { from: string; to: string }): OverlapPerson["overlap"] {
  const from = a.from > b.from ? a.from : b.from, to = a.to < b.to ? a.to : b.to;
  return from > to ? null : { from, to, days: day(to) - day(from) + 1 };
}

/** Take out what this viewer may not read. */
export function overlapFor(rows: readonly OverlapRow[], period: { from: string; to: string }, today: string, decision: CalendarVisibilityDecision, viewerEmployeeId: string | null): Pick<LeaveOverlap, "people" | "unnamed"> {
  const people: OverlapPerson[] = [], unnamed = new Set<string>();
  for (const row of rows) {
    const waiting = !AGREED.has(row.status);
    const awayNow = !waiting && row.startDate <= today && row.endDate >= today;
    const overlap = daysInCommon({ from: row.startDate, to: row.endDate }, period);
    if (!overlap && !awayNow) continue;
    const seen = entryVisibility(decision, row, viewerEmployeeId, today);
    if (seen === "hidden") {
      if (overlap) unnamed.add(row.employeeId);
      continue;
    }
    people.push({ id: row.id, employeeName: row.employeeName, leaveTypeName: seen === "full" ? row.leaveTypeName : null, startDate: row.startDate, endDate: row.endDate, waiting, awayNow, overlap });
  }
  people.sort((a, b) => Number(b.overlap != null) - Number(a.overlap != null) || a.startDate.localeCompare(b.startDate) || a.employeeName.localeCompare(b.employeeName));
  return { people, unnamed: unnamed.size };
}
