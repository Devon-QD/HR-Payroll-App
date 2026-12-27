/**
 * Client-safe leave day counting. No Prisma / generated client imports.
 * Working days are Monday–Friday excluding public holidays.
 * A weekend between two leave days is charged when the leave type says so;
 * a leave type with no choice charges it only for sick leave (as before).
 */

export type ChargeableLeaveDay = {
  date: string;
  quantity: number;
  isWorkingDay: boolean;
  isPublicHoliday: boolean;
};

function addUtcDays(iso: string, days: number): string {
  const cursor = new Date(`${iso}T00:00:00.000Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
}

function isSickCategory(category?: string | null): boolean {
  return category === "SICK";
}

/**
 * True when the inclusive range contains both the Friday before and the
 * Monday after a weekend day — the only condition that charges Sat/Sun for SICK.
 */
function sandwichWeekendApplies(
  weekendIso: string,
  dayOfWeek: number,
  startIso: string,
  endIso: string,
): boolean {
  // Saturday: Friday is −1, Monday is +2. Sunday: Friday is −2, Monday is +1.
  const fridayOffset = dayOfWeek === 6 ? -1 : -2;
  const mondayOffset = dayOfWeek === 6 ? 2 : 1;
  const fridayIso = addUtcDays(weekendIso, fridayOffset);
  const mondayIso = addUtcDays(weekendIso, mondayOffset);
  return fridayIso >= startIso && mondayIso <= endIso;
}

/**
 * Day-by-day chargeable leave builder.
 * Weekends are quantity 0 unless category is SICK and the sandwich rule applies.
 * Public holidays on Mon–Fri stay quantity 0; sandwich weekends may still charge.
 */
export function buildChargeableLeaveDays(
  startIso: string,
  endIso: string,
  holidayDates: string[] = [],
  category?: string | null,
  /** Leave type choice: charge a weekend between two leave days. Null: sick leave only. */
  chargesWeekendBetween?: boolean | null,
  countsCalendarDays = false,
): ChargeableLeaveDay[] {
  if (!startIso || !endIso || endIso < startIso) {
    return [];
  }

  const holidays = new Set(holidayDates);
  const applySandwich = chargesWeekendBetween ?? isSickCategory(category);
  const days: ChargeableLeaveDay[] = [];
  const cursor = new Date(`${startIso}T00:00:00.000Z`);
  const end = new Date(`${endIso}T00:00:00.000Z`);

  while (cursor <= end) {
    const dayOfWeek = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isPublicHoliday = holidays.has(iso);
    const isWorkingDay = !isWeekend && !isPublicHoliday;

    let quantity = 0;
    if (countsCalendarDays) {
      quantity = 1;
    } else if (isWeekend) {
      if (
        applySandwich &&
        sandwichWeekendApplies(iso, dayOfWeek, startIso, endIso)
      ) {
        quantity = 1;
      }
    } else if (!isPublicHoliday) {
      quantity = 1;
    }

    days.push({
      date: iso,
      quantity,
      isWorkingDay,
      isPublicHoliday,
    });

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return days;
}

/** Sum of chargeable quantities for an inclusive range. */
export function countChargeableLeaveDays(
  startIso: string,
  endIso: string,
  holidayDates: string[] = [],
  category?: string | null,
  chargesWeekendBetween?: boolean | null,
  countsCalendarDays = false,
): number {
  return buildChargeableLeaveDays(
    startIso,
    endIso,
    holidayDates,
    category,
    chargesWeekendBetween,
    countsCalendarDays,
  ).reduce((total, day) => total + day.quantity, 0);
}

/**
 * Thin wrapper over {@link countChargeableLeaveDays}.
 * Optional category enables SICK sandwich; omitted/default keeps weekends at 0.
 */
export function countWorkingDaysInclusive(
  startIso: string,
  endIso: string,
  holidayDates: string[] = [],
  category?: string | null,
  chargesWeekendBetween?: boolean | null,
  countsCalendarDays = false,
): number {
  return countChargeableLeaveDays(startIso, endIso, holidayDates, category, chargesWeekendBetween, countsCalendarDays);
}
