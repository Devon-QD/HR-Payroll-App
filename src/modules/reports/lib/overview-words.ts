import { monthEnd, type MonthKey } from "@/src/modules/reports/lib/insights-math";

/** What the organisation overview says under each figure, beside the month before. */

export const monthName = (key: MonthKey) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));

const round = (value: number) => Math.round(value * 10) / 10;

/** "1 joined in December, nobody left." */
export function joinedAndLeft(joined: number, left: number, month: MonthKey): string {
  const people = (count: number) => (count === 0 ? "nobody" : String(count));
  const first = `${people(joined)} joined in ${monthName(month)}`;
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}, ${people(left)} left.`;
}

/** "3 fewer than November", "Same as November". */
export function besideMonth(now: number, before: number, month: MonthKey | string): string {
  const name = /^\d{4}-\d{2}$/.test(month) ? monthName(month) : month;
  const change = round(now - before);
  if (change === 0) return `Same as ${name}`;
  return `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than ${name}`;
}

/** "1.8% more than November, TTD." Null with nothing to compare. */
export function besideMoney(now: number, before: number, name: string): string | null {
  if (before <= 0) return null;
  const percent = round(((now - before) / before) * 100);
  if (percent === 0) return `Same as ${name}, TTD.`;
  return `${Math.abs(percent)}% ${percent > 0 ? "more" : "less"} than ${name}, TTD.`;
}

/** "178.2K", "1.24M", "950". */
export function shortMoney(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toFixed(0);
}

/** Things open at the end of a month: started by then, and not finished until after it. */
export function openAtMonthEnd(rows: readonly { from: Date; to: Date | null }[], month: MonthKey): number {
  const end = new Date(`${monthEnd(month)}T23:59:59.999Z`);
  return rows.filter((row) => row.from <= end && (row.to === null || row.to > end)).length;
}

/** "Usually within 2 days": the middle time taken, rounded up. */
export function usuallyWithin(rows: readonly { from: Date; to: Date }[]): string | null {
  if (rows.length === 0) return null;
  const days = rows.map((row) => (row.to.getTime() - row.from.getTime()) / 86_400_000).sort((a, b) => a - b);
  const middle = Math.max(1, Math.ceil(days[Math.floor((days.length - 1) / 2)]!));
  return `Usually within ${middle} ${middle === 1 ? "day" : "days"}`;
}
