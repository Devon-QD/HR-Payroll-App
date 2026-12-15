/**
 * Pay engine step 4: the national minimum wage, by date.
 *
 * Trinidad and Tobago sets one hourly minimum for all workers (Minimum
 * Wages Act). Each organisation keeps its own dated list in Settings →
 * Statutory rates → Minimum wage; until someone saves one, the T&T rate
 * below is used. Client-safe: pure.
 */

export type MinimumWageRate = {
  /** First day it applies, "YYYY-MM-DD". */
  from: string;
  /** Per hour, in the pay currency. */
  hourly: number;
  /** Where it comes from (order, notice), shown beside it. */
  source?: string | null;
};

/** T&T: TT$20.50 an hour from 1 January 2024 (Minimum Wages Order 2023). [confirm with the accountant] */
export const TT_MINIMUM_WAGE_DEFAULT: readonly MinimumWageRate[] = [
  { from: "2015-01-01", hourly: 17.5, source: "Minimum Wages Order 2014" },
  { from: "2024-01-01", hourly: 20.5, source: "Minimum Wages Order 2023" },
];

/** The usual working week when a contract doesn't say. */
export const DEFAULT_HOURS_PER_WEEK = 40;

export const MINIMUM_WAGE_SETTING_CODE = "payroll.minimumWage";

/** The rate in force on a day, or null before the first one. */
export function minimumWageOn(rates: readonly MinimumWageRate[], day: string): MinimumWageRate | null {
  return [...rates].filter((rate) => rate.from <= day).sort((a, b) => a.from.localeCompare(b.from)).at(-1) ?? null;
}

/** A monthly salary as an hourly amount, for a working week of `hoursPerWeek`. */
export function hourlyEquivalent(monthlySalary: number, hoursPerWeek: number): number {
  if (!(hoursPerWeek > 0)) return 0;
  return (monthlySalary * 12) / 52 / hoursPerWeek;
}

/** Cleans a saved list: valid dates and positive rates only, one per day, oldest first. */
export function normalizeMinimumWageRates(value: unknown): MinimumWageRate[] {
  const rows = Array.isArray(value) ? value : [];
  const byDay = new Map<string, MinimumWageRate>();
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const { from, hourly, source } = row as Record<string, unknown>;
    if (typeof from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from)) continue;
    const rate = typeof hourly === "number" ? hourly : Number(hourly);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    byDay.set(from, { from, hourly: Math.round(rate * 100) / 100, source: typeof source === "string" && source.trim() ? source.trim() : null });
  }
  return [...byDay.values()].sort((a, b) => a.from.localeCompare(b.from));
}
