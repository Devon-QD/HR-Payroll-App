/** Pure calendar grid helpers for Who’s Out (UTC calendar days). */

export type CalendarViewMode = "month" | "week";

export function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function parseIsoDay(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Monday-start week containing `day`. */
export function startOfWeekMonday(day: Date): Date {
  const result = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
  );
  const weekday = result.getUTCDay(); // 0 Sun … 6 Sat
  const offset = weekday === 0 ? -6 : 1 - weekday;
  result.setUTCDate(result.getUTCDate() + offset);
  return result;
}

export function endOfWeekSunday(day: Date): Date {
  const start = startOfWeekMonday(day);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return end;
}

export function startOfMonth(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
}

export function endOfMonth(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0));
}

export function addMonths(day: Date, delta: number): Date {
  return new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + delta, 1),
  );
}

export function addDays(day: Date, delta: number): Date {
  const result = new Date(day);
  result.setUTCDate(result.getUTCDate() + delta);
  return result;
}

export function eachDayInclusive(from: Date, to: Date): string[] {
  const days: string[] = [];
  const cursor = new Date(from);
  const end = new Date(to);
  while (cursor.getTime() <= end.getTime()) {
    days.push(isoDay(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

/** Month grid includes leading/trailing days so weeks are complete (Mon–Sun). */
export function monthGridRange(anchor: Date): { from: Date; to: Date } {
  const monthStart = startOfMonth(anchor);
  const monthEnd = endOfMonth(anchor);
  return {
    from: startOfWeekMonday(monthStart),
    to: endOfWeekSunday(monthEnd),
  };
}

export function weekGridRange(anchor: Date): { from: Date; to: Date } {
  return {
    from: startOfWeekMonday(anchor),
    to: endOfWeekSunday(anchor),
  };
}

export function chunkWeeks(days: string[]): string[][] {
  const weeks: string[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }
  return weeks;
}

export function resolveCalendarWindow(input: {
  view: CalendarViewMode;
  anchorIso: string;
}): { from: string; to: string; anchor: string } {
  const anchor = parseIsoDay(input.anchorIso);
  const range =
    input.view === "week" ? weekGridRange(anchor) : monthGridRange(anchor);
  return {
    from: isoDay(range.from),
    to: isoDay(range.to),
    anchor: isoDay(
      input.view === "week" ? startOfWeekMonday(anchor) : startOfMonth(anchor),
    ),
  };
}

export function shiftCalendarAnchor(
  view: CalendarViewMode,
  anchorIso: string,
  direction: -1 | 1,
): string {
  const anchor = parseIsoDay(anchorIso);
  if (view === "week") {
    return isoDay(addDays(startOfWeekMonday(anchor), direction * 7));
  }
  return isoDay(addMonths(startOfMonth(anchor), direction));
}

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
