/**
 * Which statutory dates belong on Home. A monthly filing shows from ten
 * days before the 15th until a week after. TD4 shows in the three weeks
 * before 28 February. Older dates stay in Reports.
 */

import { monthlyDueDate, td4DueOn } from "@/src/modules/payroll/lib/pay-rules";

const DAY_MS = 86_400_000;
const FILING_AHEAD_DAYS = 10;
const OVERDUE_DAYS = 7;
const TD4_AHEAD_DAYS = 21;

export type HomeReminder = {
  due: string;
  dueInDays: number;
  reason: string;
};

function daysFrom(today: string, due: string): number {
  return Math.round(
    (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS,
  );
}

function inWindow(dueInDays: number, ahead: number): boolean {
  return dueInDays >= -OVERDUE_DAYS && dueInDays <= ahead;
}

function pad(month: number): string {
  return String(month).padStart(2, "0");
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function monthLabel(year: number, month: number): string {
  return new Intl.DateTimeFormat("en-TT", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${year}-${pad(month)}-01T12:00:00Z`));
}

function shortDue(isoDate: string): string {
  return new Intl.DateTimeFormat("en-TT", {
    day: "numeric",
    month: "short",
    year: isoDate.slice(0, 4) === new Date().getUTCFullYear().toString() ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T12:00:00Z`));
}

/** NIS, PAYE and Health Surcharge: the Pay rules' day (15th by default) of the month after the pay month. */
export function filingReminder(today: string, dueDay?: number): HomeReminder | null {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const candidates = [0, 1].map((delta) => {
    const dueMonth = addMonths(year, month, delta);
    const period = addMonths(dueMonth.year, dueMonth.month, -1);
    const due = monthlyDueDate(`${period.year}-${pad(period.month)}`, dueDay)!;
    return { due, period, dueInDays: daysFrom(today, due) };
  });
  const chosen = candidates
    .filter((item) => inWindow(item.dueInDays, FILING_AHEAD_DAYS))
    .sort((a, b) => a.dueInDays - b.dueInDays)[0];
  if (!chosen) return null;
  return {
    due: chosen.due,
    dueInDays: chosen.dueInDays,
    reason: `${monthLabel(chosen.period.year, chosen.period.month)} · due ${shortDue(chosen.due)}`,
  };
}

/** TD4 certificates and the summary: the Pay rules' day (28 February by default) of the following year. */
export function td4Reminder(today: string, td4Due?: string): HomeReminder | null {
  const year = Number(today.slice(0, 4));
  // The due day is in the year after the income year: last year's, or this year's late in the year.
  const chosen = [year - 1, year]
    .map((incomeYear) => ({ incomeYear, due: td4DueOn(incomeYear, td4Due) }))
    .map((item) => ({ ...item, dueInDays: daysFrom(today, item.due) }))
    .find((item) => inWindow(item.dueInDays, TD4_AHEAD_DAYS));
  if (!chosen) return null;
  const { incomeYear, due, dueInDays } = chosen;
  return {
    due,
    dueInDays,
    reason: `Income year ${incomeYear} · due ${shortDue(due)}`,
  };
}
