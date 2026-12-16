/** Date facts the People directory shows beside a person. Dates are YYYY-MM-DD. */

const DAY_MS = 86_400_000;

function dayNumber(isoDate: string): number {
  return Date.UTC(
    Number(isoDate.slice(0, 4)),
    Number(isoDate.slice(5, 7)) - 1,
    Number(isoDate.slice(8, 10)),
  ) / DAY_MS;
}

/** Whole days from `today` to `date` (negative when `date` is past). */
export function daysFrom(today: string, date: string): number {
  return Math.round(dayNumber(date.slice(0, 10)) - dayNumber(today.slice(0, 10)));
}

/** Days a hire counts as "New" in the directory. */
export const NEW_HIRE_DAYS = 30;

/** Started within the last 30 days (today included, future starts not). */
export function isNewHire(hireDate: string, today: string): boolean {
  const days = daysFrom(today, hireDate);
  return days <= 0 && days > -NEW_HIRE_DAYS;
}

/** A contract ending this soon is highlighted. */
export const CONTRACT_ENDING_SOON_DAYS = 90;

export type ContractEnd =
  | { kind: "none" }
  | { kind: "ended"; date: string }
  | { kind: "soon"; date: string; days: number }
  | { kind: "later"; date: string; days: number };

export function contractEnd(endDate: string | null | undefined, today: string): ContractEnd {
  if (!endDate) return { kind: "none" };
  const date = endDate.slice(0, 10);
  const days = daysFrom(today, date);
  if (days < 0) return { kind: "ended", date };
  if (days <= CONTRACT_ENDING_SOON_DAYS) return { kind: "soon", date, days };
  return { kind: "later", date, days };
}

/** "today", "tomorrow", "in 12 days". */
export function inDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}
