/**
 * Pure helpers for People and payroll insights: month buckets, headcount at
 * a date, starters / leavers per month and turnover. Client-safe.
 */

export type MonthKey = string; // "2026-12"

/** The last `count` months up to and including `now`'s month, oldest first. */
export function lastMonths(now: Date, count: number): MonthKey[] {
  const keys: MonthKey[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

export function monthOf(date: Date | string): MonthKey {
  const iso = typeof date === "string" ? date : date.toISOString();
  return iso.slice(0, 7);
}

/** Last day of a month key, as an ISO date. */
export function monthEnd(key: MonthKey): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Short label, e.g. "Dec" (with the year on January and the first month). */
export function monthLabel(key: MonthKey, first: boolean): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  return first || m === 1 ? `${name} ${String(y).slice(2)}` : name;
}

export type TenureRow = { hireDate: string | null; terminationDate: string | null };

/** Staff employed on a date (hired on or before it, not yet left). */
export function headcountOn(people: readonly TenureRow[], isoDate: string): number {
  return people.filter((p) => (!p.hireDate || p.hireDate <= isoDate) && (!p.terminationDate || p.terminationDate > isoDate)).length;
}

/** Count of items per month for the given months (missing months are 0). */
export function countByMonth(dates: readonly (string | null)[], months: readonly MonthKey[]): number[] {
  const counts = new Map<MonthKey, number>(months.map((m) => [m, 0]));
  for (const d of dates) {
    if (!d) continue;
    const key = monthOf(d);
    if (counts.has(key)) counts.set(key, counts.get(key)! + 1);
  }
  return months.map((m) => counts.get(m)!);
}

/** Sum of values per month for the given months. */
export function sumByMonth(rows: readonly { date: string; value: number }[], months: readonly MonthKey[]): number[] {
  const sums = new Map<MonthKey, number>(months.map((m) => [m, 0]));
  for (const row of rows) {
    const key = monthOf(row.date);
    if (sums.has(key)) sums.set(key, sums.get(key)! + row.value);
  }
  return months.map((m) => Math.round(sums.get(m)! * 100) / 100);
}

/** Leavers as a share of the average headcount, in percent (one decimal). */
export function turnoverPercent(leavers: number, headcounts: readonly number[]): number {
  const usable = headcounts.filter((h) => h > 0);
  if (!usable.length) return 0;
  const average = usable.reduce((a, b) => a + b, 0) / usable.length;
  return Math.round((leavers / average) * 1000) / 10;
}

/** Top `limit` entries by value; the rest folded into "Other". */
export function topWithOther<T extends { label: string; value: number }>(rows: readonly T[], limit: number): Array<T | { label: string; value: number }> {
  const sorted = [...rows].filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= limit) return sorted;
  const top = sorted.slice(0, limit - 1);
  const rest = sorted.slice(limit - 1).reduce((sum, r) => sum + r.value, 0);
  return [...top, { label: "Other", value: Math.round(rest * 100) / 100 }];
}
