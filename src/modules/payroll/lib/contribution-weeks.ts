/**
 * Trinidad & Tobago statutory contribution weeks = Mondays in the pay period.
 * Uses date-only UTC midday (matches payroll period bounds elsewhere).
 */

import { roundToCents } from "@/src/modules/payroll/lib/money";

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

/**
 * Pay rules: which weeks count for NIS and Health Surcharge. MONDAYS (as
 * before): a week counts when its Monday is employed. ANY_DAY: a week
 * (Monday to Sunday) counts when any day of it is employed. Either way a
 * week belongs to the period its Monday is in, so it is never counted twice.
 */
export type ContributionWeekMethod = "MONDAYS" | "ANY_DAY";

/**
 * How many of the period's weeks each range gets. A week goes to the first
 * range (in date order) that covers its Monday, or with ANY_DAY any day of
 * it, so a week split between two contracts is counted once.
 */
export function weeksPerRange(
  periodStart: Date | string,
  periodEnd: Date | string,
  ranges: Array<{ startDate: string; endDate: string }>,
  method: ContributionWeekMethod = "MONDAYS",
): number[] {
  const counts = ranges.map(() => 0);
  if (ranges.length === 0) return counts;
  const order = ranges
    .map((range, index) => ({ range, index }))
    .sort((a, b) => a.range.startDate.localeCompare(b.range.startDate));
  for (const monday of listMondaysInRange(periodStart, periodEnd)) {
    const first = monday.toISOString().slice(0, 10);
    const sunday = new Date(monday);
    sunday.setUTCDate(sunday.getUTCDate() + 6);
    const last = method === "ANY_DAY" ? sunday.toISOString().slice(0, 10) : first;
    const hit = order.find(({ range }) => range.startDate <= last && range.endDate >= first);
    if (hit) counts[hit.index] += 1;
  }
  return counts;
}

/** Weeks of the period covered by the ranges, by the chosen method. */
export function countWeeksCoveredByRanges(
  periodStart: Date | string,
  periodEnd: Date | string,
  ranges: Array<{ startDate: string; endDate: string }>,
  method: ContributionWeekMethod = "MONDAYS",
): number {
  return weeksPerRange(periodStart, periodEnd, ranges, method).reduce((sum, value) => sum + value, 0);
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

/** Mondays in a calendar tax year, including years that contain 53 Mondays. */
export function countMondaysInTaxYear(taxYear: number): number {
  return countMondaysInRange(
    new Date(Date.UTC(taxYear, 0, 1, 12)),
    new Date(Date.UTC(taxYear, 11, 31, 12)),
  );
}

export type ProjectedEmployeeNisInput = {
  taxYear: number;
  /** Period end already included in `periodNisEmployee`. */
  periodEnd: Date | string;
  employmentStart?: Date | string | null;
  employmentEnd?: Date | string | null;
  /** Employee NIS paid before this period (this employer and prior employers). */
  nisPaidBeforePeriod?: number;
  /** Employee NIS for this period (already calculated from its own weeks). */
  periodNisEmployee?: number;
  /**
   * Employee weekly amount for Mondays after this period.
   * Zero when the employee is not eligible (exempt, Class Z, below the floor).
   */
  employeeWeeklyRemaining?: number;
};

export type ProjectedEmployeeNis = {
  weeksInTaxYear: number;
  weeksInEmployment: number;
  remainingWeeksAfterPeriod: number;
  annualEmployeeNis: number;
};

function asDate(value: Date | string): Date {
  return typeof value === "string"
    ? new Date(`${value.slice(0, 10)}T12:00:00.000Z`)
    : new Date(
        Date.UTC(
          value.getUTCFullYear(),
          value.getUTCMonth(),
          value.getUTCDate(),
          12,
        ),
      );
}

function addDays(value: Date, days: number): Date {
  const next = new Date(value.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/**
 * Project annual employee NIS from contributions already paid plus Mondays
 * still to be worked at the current weekly rate. Past rate changes stay in
 * the paid amounts; they are not rebuilt from today's class.
 */
export function projectEmployeeNisAnnual(
  input: ProjectedEmployeeNisInput,
): ProjectedEmployeeNis {
  const yearStart = new Date(Date.UTC(input.taxYear, 0, 1, 12));
  const yearEnd = new Date(Date.UTC(input.taxYear, 11, 31, 12));
  const hired = input.employmentStart
    ? asDate(input.employmentStart)
    : yearStart;
  const ended = input.employmentEnd ? asDate(input.employmentEnd) : yearEnd;
  const employedStart = hired.getTime() > yearStart.getTime() ? hired : yearStart;
  const employedEnd = ended.getTime() < yearEnd.getTime() ? ended : yearEnd;

  const weeksInTaxYear = countMondaysInTaxYear(input.taxYear);
  const weeksInEmployment =
    employedEnd.getTime() < employedStart.getTime()
      ? 0
      : countMondaysInRange(employedStart, employedEnd);

  const periodEnd = asDate(input.periodEnd);
  const remainingStart = addDays(periodEnd, 1);
  const windowStart =
    remainingStart.getTime() > employedStart.getTime()
      ? remainingStart
      : employedStart;
  const remainingWeeksAfterPeriod =
    employedEnd.getTime() < windowStart.getTime()
      ? 0
      : countMondaysInRange(windowStart, employedEnd);

  const paidBefore = Math.max(0, input.nisPaidBeforePeriod ?? 0);
  const periodNis = Math.max(0, input.periodNisEmployee ?? 0);
  const weekly = Math.max(0, input.employeeWeeklyRemaining ?? 0);

  return {
    weeksInTaxYear,
    weeksInEmployment,
    remainingWeeksAfterPeriod,
    annualEmployeeNis: roundToCents(
      paidBefore + periodNis + weekly * remainingWeeksAfterPeriod,
    ),
  };
}
