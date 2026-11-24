/**
 * Trinidad & Tobago statutory contribution weeks = Mondays in the pay period.
 * Uses date-only UTC midday (matches payroll period bounds elsewhere).
 */

function toUtcNoon(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12),
  );
}

function parseDay(value: Date | string): Date {
  if (typeof value === "string") {
    return new Date(`${value.slice(0, 10)}T12:00:00.000Z`);
  }
  return toUtcNoon(value);
}

/**
 * Mondays whose calendar date falls within [periodStart, periodEnd] inclusive,
 * in chronological order (Wk 1 = first Monday of the pay period).
 */
export function listMondaysInRange(
  periodStart: Date | string,
  periodEnd: Date | string,
): Date[] {
  const start = parseDay(periodStart);
  const end = parseDay(periodEnd);

  if (start.getTime() > end.getTime()) {
    return [];
  }

  const firstMonday = new Date(start);
  const daysUntilMonday = (8 - firstMonday.getUTCDay()) % 7;
  firstMonday.setUTCDate(firstMonday.getUTCDate() + daysUntilMonday);

  const mondays: Date[] = [];
  for (
    const cursor = new Date(firstMonday);
    cursor.getTime() <= end.getTime();
    cursor.setUTCDate(cursor.getUTCDate() + 7)
  ) {
    mondays.push(new Date(cursor));
  }

  return mondays;
}

/**
 * Count Mondays whose calendar date falls within [periodStart, periodEnd]
 * inclusive (date-only).
 */
export function countMondaysInRange(periodStart: Date, periodEnd: Date): number {
  return listMondaysInRange(periodStart, periodEnd).length;
}

/**
 * Count Mondays in the pay period that fall inside at least one employment
 * coverage range. Unpaid gaps (no contract) are not contribution weeks.
 * Empty ranges → 0 (no employment coverage in the period).
 */
export function countMondaysCoveredByRanges(
  periodStart: Date | string,
  periodEnd: Date | string,
  ranges: Array<{ startDate: string; endDate: string }>,
): number {
  if (ranges.length === 0) {
    return 0;
  }

  const mondays = listMondaysInRange(periodStart, periodEnd);
  let count = 0;
  for (const monday of mondays) {
    const mondayIso = monday.toISOString().slice(0, 10);
    const covered = ranges.some(
      (range) => mondayIso >= range.startDate && mondayIso <= range.endDate,
    );
    if (covered) {
      count += 1;
    }
  }
  return count;
}

/** Count Mondays in a calendar month (`month` is 1–12). */
export function countMondaysInMonth(year: number, month: number): number {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return 0;
  }

  const periodStart = new Date(Date.UTC(year, month - 1, 1, 12));
  const periodEnd = new Date(Date.UTC(year, month, 0, 12));
  return countMondaysInRange(periodStart, periodEnd);
}
