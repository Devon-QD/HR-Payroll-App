/**
 * How many days before a probation ends the app starts warning about it
 * (Home, the inbox, team space, contract monitor, the daily reminder). One
 * owner-editable value: Settings → Employment setup. 30 days keeps the
 * behaviour from before it was a setting. Client-safe.
 */

/** camelCase on purpose: dotted lower-case codes read as permission codes. */
export const PROBATION_WARNING_SETTING_CODE = "hr.probationWarningDays";

export const DEFAULT_PROBATION_WARNING_DAYS = 30;
export const MIN_PROBATION_WARNING_DAYS = 1;
export const MAX_PROBATION_WARNING_DAYS = 180;

const inRange = (days: unknown): days is number =>
  typeof days === "number" &&
  Number.isInteger(days) &&
  days >= MIN_PROBATION_WARNING_DAYS &&
  days <= MAX_PROBATION_WARNING_DAYS;

/** The stored value `{ days }`; anything missing or out of range falls back to 30. */
export function parseProbationWarningDays(value: unknown): number {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const days = (value as { days?: unknown }).days;
    if (inRange(days)) return days;
  }
  return DEFAULT_PROBATION_WARNING_DAYS;
}

/** Reads the form's days field. */
export function readProbationWarningDays(raw: string): { ok: true; days: number } | { ok: false; message: string } {
  const text = raw.trim();
  const days = text === "" ? Number.NaN : Number(text);
  if (!inRange(days)) {
    return {
      ok: false,
      message: `Enter whole days from ${MIN_PROBATION_WARNING_DAYS} to ${MAX_PROBATION_WARNING_DAYS}.`,
    };
  }
  return { ok: true, days };
}

/** Ended already, or ends within the warning window. */
export function isProbationEndingSoon(daysUntilEnd: number, warningDays: number): boolean {
  return daysUntilEnd <= warningDays;
}

export function describeProbationWindow(warningDays: number): string {
  return `${warningDays} day${warningDays === 1 ? "" : "s"}`;
}
