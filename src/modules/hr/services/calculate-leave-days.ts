import { Prisma } from "@/generated/prisma/client";

import { buildChargeableLeaveDays } from "@/src/modules/hr/lib/leave-day-math";

export type CalculatedLeaveDay = {
  leaveDate: Date;
  quantity: Prisma.Decimal;
  isWorkingDay: boolean;
  isPublicHoliday: boolean;
};

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function toIsoDate(value: Date): string {
  return startOfUtcDay(value).toISOString().slice(0, 10);
}

/**
 * Count leave days between inclusive start/end.
 * Working days are Monday–Friday excluding organization holidays.
 * Optional category: SICK applies the Fri–Mon sandwich (Sat/Sun charged);
 * other/omitted categories keep weekend quantity 0.
 */
export function calculateLeaveDays({
  startDate,
  endDate,
  holidayDates = [],
  category,
  chargesWeekendBetween,
  countsCalendarDays = false,
}: {
  startDate: Date;
  endDate: Date;
  /** ISO `YYYY-MM-DD` holiday dates (UTC calendar). */
  holidayDates?: string[];
  /** Leave type category; only `"SICK"` enables sandwich weekends. */
  category?: string | null;
  /** Leave type choice: charge a weekend between two leave days. Null: sick leave only. */
  chargesWeekendBetween?: boolean | null;
  /** Leave type choice: every day counts, weekends and holidays too. */
  countsCalendarDays?: boolean;
}): {
  days: CalculatedLeaveDay[];
  requestedQuantity: Prisma.Decimal;
} {
  const start = startOfUtcDay(startDate);
  const end = startOfUtcDay(endDate);

  if (end < start) {
    throw new Error("Leave end date cannot be before the start date.");
  }

  const built = buildChargeableLeaveDays(
    toIsoDate(start),
    toIsoDate(end),
    holidayDates,
    category,
    chargesWeekendBetween,
    countsCalendarDays,
  );

  const days: CalculatedLeaveDay[] = built.map((day) => ({
    leaveDate: new Date(`${day.date}T00:00:00.000Z`),
    quantity: new Prisma.Decimal(day.quantity),
    isWorkingDay: day.isWorkingDay,
    isPublicHoliday: day.isPublicHoliday,
  }));

  const requestedQuantity = days.reduce(
    (total, day) => total.plus(day.quantity),
    new Prisma.Decimal(0),
  );

  return {
    days,
    requestedQuantity,
  };
}
