/**
 * Guard for pay periods that straddle an NIS rate change.
 *
 * A pay run resolves one statutory schedule per period (as of the period end)
 * and charges it for every contribution week (Monday) in the period. That is
 * correct only when no Monday in the period falls before a schedule's
 * effective date. For calendar-month periods this holds for the 2026 and 2027
 * changes (both start on the first Monday of January), but a weekly or
 * fortnightly period such as 28 Dec – 10 Jan would charge the 28 Dec week at
 * the new rate. Such periods are blocked rather than miscalculated.
 */

import { listMondaysInRange } from "@/src/modules/payroll/lib/contribution-weeks";

function dayKey(value: Date | string): string {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function previousDay(key: string): string {
  const date = new Date(`${key}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Effective dates (YYYY-MM-DD) that fall inside the period after its first day
 * while at least one contribution week (Monday) of the period precedes them.
 * Those periods would mix two rate schedules.
 */
export function findStatutoryChangesSplittingPeriod(
  periodStart: Date | string,
  periodEnd: Date | string,
  effectiveFromDates: Iterable<string>,
): string[] {
  const start = dayKey(periodStart);
  const end = dayKey(periodEnd);
  const splits = new Set<string>();

  for (const raw of effectiveFromDates) {
    const effectiveFrom = dayKey(raw);
    if (effectiveFrom <= start || effectiveFrom > end) {
      continue;
    }
    if (listMondaysInRange(start, previousDay(effectiveFrom)).length > 0) {
      splits.add(effectiveFrom);
    }
  }

  return [...splits].sort();
}
