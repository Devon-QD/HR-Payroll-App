/**
 * Pure helpers for the live Who's Out page (client-safe, UTC calendar days).
 *
 * "Working day" here means Monday to Friday and not an organisation holiday.
 * Counts are calendar-based so the page can show "day 3 of 8" without loading
 * every request day; half days and hours-based leave still read sensibly.
 */

const DAY_MS = 86_400_000;

function parse(iso: string): number {
  return Date.parse(`${iso}T00:00:00.000Z`);
}

export function addIsoDays(iso: string, delta: number): string {
  return new Date(parse(iso) + delta * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
export function isoWeekday(iso: string): number {
  return (new Date(parse(iso)).getUTCDay() + 6) % 7;
}

export function isWorkingDay(iso: string, holidays: ReadonlySet<string>): boolean {
  return isoWeekday(iso) < 5 && !holidays.has(iso);
}

/** Working days from `from` to `to`, both included. 0 when `to` is before `from`. */
export function countWorkingDays(
  from: string,
  to: string,
  holidays: ReadonlySet<string>,
): number {
  let count = 0;
  for (let day = from; day <= to; day = addIsoDays(day, 1)) {
    if (isWorkingDay(day, holidays)) count += 1;
  }
  return count;
}

/** The first working day after `iso`. */
export function nextWorkingDay(iso: string, holidays: ReadonlySet<string>): string {
  let day = addIsoDays(iso, 1);
  // A year of non-working days would be a data error; stop well before that.
  for (let i = 0; i < 366 && !isWorkingDay(day, holidays); i += 1) {
    day = addIsoDays(day, 1);
  }
  return day;
}

/** Statuses still going through approval (drawn dashed, never "on leave now"). */
export const PENDING_LEAVE_STATUSES: ReadonlySet<string> = new Set([
  "SUBMITTED",
  "AWAITING_ACKNOWLEDGEMENT",
  "PENDING_APPROVAL",
  "MANAGER_APPROVED",
]);

export function isPendingLeave(status: string): boolean {
  return PENDING_LEAVE_STATUSES.has(status);
}

export type LeavePhase = "live" | "upcoming" | "pending" | "finished";

type Span = { startDate: string; endDate: string; status: string };

/** Where a request stands relative to today. */
export function leavePhase(entry: Span, today: string): LeavePhase {
  if (isPendingLeave(entry.status)) return "pending";
  if (entry.endDate < today) return "finished";
  if (entry.startDate > today) return "upcoming";
  return "live";
}

export function isOnLeaveNow(entry: Span, today: string): boolean {
  return leavePhase(entry, today) === "live";
}

export type LeaveProgress = {
  /** Working days in the whole request. */
  total: number;
  /** Working days taken up to and including today. */
  used: number;
  /** Working days still to come after today. */
  left: number;
  /** First working day after the leave ends. */
  backOn: string;
};

export function leaveProgress(
  entry: Span,
  today: string,
  holidays: ReadonlySet<string>,
): LeaveProgress {
  const total = countWorkingDays(entry.startDate, entry.endDate, holidays);
  const usedUntil = entry.endDate < today ? entry.endDate : today;
  const used = entry.startDate > today ? 0 : countWorkingDays(entry.startDate, usedUntil, holidays);
  return {
    total,
    used,
    left: Math.max(0, total - used),
    backOn: nextWorkingDay(entry.endDate, holidays),
  };
}

/** Distinct people with approved leave on `day`. */
export function peopleOutOn<T extends Span & { employeeId: string }>(
  entries: readonly T[],
  day: string,
): T[] {
  const byPerson = new Map<string, T>();
  for (const entry of entries) {
    if (isPendingLeave(entry.status)) continue;
    if (entry.startDate <= day && entry.endDate >= day && !byPerson.has(entry.employeeId)) {
      byPerson.set(entry.employeeId, entry);
    }
  }
  return [...byPerson.values()];
}

export type CoverLevel = "covered" | "atMinimum" | "below" | "unknown";

/**
 * How a team stands on a day. Without a minimum, "covered" while anyone is
 * left at work and "below" only when everyone is out.
 */
export function coverLevel(input: {
  headcount: number;
  out: number;
  minimumOnDuty: number | null;
}): CoverLevel {
  if (input.headcount <= 0) return "unknown";
  const atWork = Math.max(0, input.headcount - input.out);
  if (input.minimumOnDuty === null) return atWork === 0 ? "below" : "covered";
  if (atWork < input.minimumOnDuty) return "below";
  if (atWork === input.minimumOnDuty) return "atMinimum";
  return "covered";
}
