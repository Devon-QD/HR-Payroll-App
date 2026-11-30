/**
 * Business time zone for "today", default dates, and date stamps.
 *
 * `todayIsoDate()` is the UTC date — in Trinidad
 * (UTC-4) that is already *tomorrow* from 8 PM. Use these helpers instead.
 * Override per deployment with NEXT_PUBLIC_APP_TIME_ZONE.
 */
export const APP_TIME_ZONE =
  process.env.NEXT_PUBLIC_APP_TIME_ZONE?.trim() || "America/Port_of_Spain";

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function isoDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    // en-CA formats as YYYY-MM-DD.
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** Calendar date (YYYY-MM-DD) of `date` in the business time zone. */
export function isoDateInTimeZone(
  date: Date,
  timeZone: string = APP_TIME_ZONE,
): string {
  try {
    return isoDateFormatter(timeZone).format(date);
  } catch {
    return isoDateFormatter("UTC").format(date);
  }
}

/** Today's calendar date (YYYY-MM-DD) in the business time zone. */
export function todayIsoDate(timeZone: string = APP_TIME_ZONE): string {
  return isoDateInTimeZone(new Date(), timeZone);
}
