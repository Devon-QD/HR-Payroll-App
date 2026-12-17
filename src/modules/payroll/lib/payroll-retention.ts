/**
 * Payroll record retention: posted pay runs are kept this many years after the
 * end of the month they pay. Null keeps today's behaviour (no limit beyond the
 * Deleting records switch).
 */
export const PAYROLL_RETENTION_SETTING_CODE = "payroll.recordRetention";

/** Usual legal period to suggest on the form (T&T: generally 6 years). */
export const SUGGESTED_RETENTION_YEARS = 6;
export const MAX_RETENTION_YEARS = 50;

export type PayrollRetention = { years: number | null };

export function parsePayrollRetention(value: unknown): PayrollRetention {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const years = (value as { years?: unknown }).years;
    if (typeof years === "number" && Number.isInteger(years) && years >= 1 && years <= MAX_RETENTION_YEARS) {
      return { years };
    }
  }
  return { years: null };
}

/** Reads the form's years field: blank means no limit. */
export function readRetentionYears(raw: string): { ok: true; years: number | null } | { ok: false; message: string } {
  const text = raw.trim();
  if (text === "") return { ok: true, years: null };
  const years = Number(text);
  if (!Number.isInteger(years) || years < 1 || years > MAX_RETENTION_YEARS) {
    return { ok: false, message: `Enter whole years from 1 to ${MAX_RETENTION_YEARS}, or leave it blank for no limit.` };
  }
  return { ok: true, years };
}

/** The first day a posted run for a period ending `periodEnd` may be deleted. */
export function retainedUntil(periodEnd: string, years: number): string {
  const end = new Date(`${periodEnd.slice(0, 10)}T00:00:00.000Z`);
  const until = new Date(Date.UTC(end.getUTCFullYear() + years, end.getUTCMonth(), end.getUTCDate() + 1));
  return until.toISOString().slice(0, 10);
}

/** Null when deleting is allowed; otherwise the first day it will be. */
export function retentionBlocksDelete(periodEnd: string, years: number | null, today: string): string | null {
  if (years == null) return null;
  const until = retainedUntil(periodEnd, years);
  return today.slice(0, 10) < until ? until : null;
}

export function retentionBlockedMessage(years: number, until: string): string {
  return `Posted payroll is kept for ${years} year${years === 1 ? "" : "s"} (Settings → Security switches). This pay run can be deleted from ${until}. Use a correction run instead.`;
}
