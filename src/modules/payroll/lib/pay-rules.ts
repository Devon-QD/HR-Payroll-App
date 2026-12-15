/**
 * Pay rules: the organisation's choices for how pay is worked out where the
 * law or practice can differ, by the date they apply (Settings → Statutory
 * rates → Pay rules). Until someone saves one, the defaults below are used.
 * They are starting choices, not confirmed law: change them to fit.
 * Client-safe: pure.
 */

/** How a monthly salary becomes an hourly rate. */
export const SALARIED_HOURLY_METHODS = ["WEEKLY_HOURS", "MONTHLY_HOURS", "WORKING_DAYS"] as const;
export type SalariedHourlyMethod = (typeof SALARIED_HOURLY_METHODS)[number];

/** How a day of paid leave is paid to someone paid by the hour. */
export const LEAVE_PAY_METHODS = ["NORMAL_DAY", "AVERAGE_DAY"] as const;
export type LeavePayMethod = (typeof LEAVE_PAY_METHODS)[number];

export type PayRulesVersion = {
  /** First day it applies, "YYYY-MM-DD". */
  from: string;
  /** Where it comes from (agreement, policy), shown beside it. */
  source: string | null;
  salariedHourly: SalariedHourlyMethod;
  /** Hours in a month, for MONTHLY_HOURS. */
  monthlyHours: number;
  leavePay: LeavePayMethod;
  /** Weeks of approved hours to average, for AVERAGE_DAY. */
  averageWeeks: number;
};

export const PAY_RULES_SETTING_CODE = "payroll.payRules";

/** 40 hours × 52 weeks ÷ 12 months. */
export const DEFAULT_MONTHLY_HOURS = 173.33;
export const DEFAULT_AVERAGE_WEEKS = 13;

export const PAY_RULES_DEFAULT: readonly PayRulesVersion[] = [
  {
    from: "2015-01-01",
    source: null,
    salariedHourly: "WEEKLY_HOURS",
    monthlyHours: DEFAULT_MONTHLY_HOURS,
    leavePay: "NORMAL_DAY",
    averageWeeks: DEFAULT_AVERAGE_WEEKS,
  },
];

export const SALARIED_HOURLY_LABEL: Record<SalariedHourlyMethod, string> = {
  WEEKLY_HOURS: "Salary × 12 ÷ 52 ÷ the contract's hours a week",
  MONTHLY_HOURS: "Salary ÷ a fixed number of hours a month",
  WORKING_DAYS: "Salary ÷ (the month's working days × hours a day)",
};

export const LEAVE_PAY_LABEL: Record<LeavePayMethod, string> = {
  NORMAL_DAY: "A normal day: the contract's hours a day",
  AVERAGE_DAY: "An average day: the hours of an average day worked over recent weeks",
};

/** The version in force on a day: the latest that has started, else the first. */
export function payRulesOn(versions: readonly PayRulesVersion[], day: string): PayRulesVersion {
  const sorted = [...versions].sort((a, b) => a.from.localeCompare(b.from));
  return sorted.filter((version) => version.from <= day).at(-1) ?? sorted[0] ?? PAY_RULES_DEFAULT[0]!;
}

/** Monday to Friday in the month of `day` ("YYYY-MM-DD"). */
export function weekdaysInMonth(day: string): number {
  const [year, month] = day.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let count = 0;
  for (let date = 1; date <= last; date += 1) {
    const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

/**
 * A monthly salary as an hourly rate, by the chosen method. `month` is any
 * day in the month being paid (for WORKING_DAYS).
 */
export function salariedHourlyRate(input: {
  monthly: number;
  hoursPerWeek: number;
  rules: Pick<PayRulesVersion, "salariedHourly" | "monthlyHours">;
  month: string;
}): number {
  const week = input.hoursPerWeek > 0 ? input.hoursPerWeek : 40;
  switch (input.rules.salariedHourly) {
    case "MONTHLY_HOURS":
      return input.rules.monthlyHours > 0 ? input.monthly / input.rules.monthlyHours : 0;
    case "WORKING_DAYS":
      return input.monthly / (weekdaysInMonth(input.month) * (week / 5));
    default:
      return (input.monthly * 12) / 52 / week;
  }
}

/** Plain words for a version's hourly-rate choice. */
export function salariedHourlyText(version: PayRulesVersion): string {
  return version.salariedHourly === "MONTHLY_HOURS"
    ? `Salary ÷ ${version.monthlyHours} hours a month`
    : SALARIED_HOURLY_LABEL[version.salariedHourly];
}

export function leavePayText(version: PayRulesVersion): string {
  return version.leavePay === "AVERAGE_DAY"
    ? `An average day: the hours of an average day worked over the last ${version.averageWeeks} weeks`
    : LEAVE_PAY_LABEL.NORMAL_DAY;
}

type Checked = { ok: true; version: PayRulesVersion } | { ok: false; message: string };

/** Checks one version from a form or a saved value. */
export function checkPayRulesVersion(value: unknown): Checked {
  if (typeof value !== "object" || value === null) return { ok: false, message: "Fill in the pay rules." };
  const raw = value as Record<string, unknown>;
  const from = typeof raw.from === "string" ? raw.from.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { ok: false, message: "Enter the date the rules apply from." };
  const source = typeof raw.source === "string" && raw.source.trim() ? raw.source.trim().slice(0, 200) : null;
  const salariedHourly = (SALARIED_HOURLY_METHODS as readonly string[]).includes(raw.salariedHourly as string)
    ? (raw.salariedHourly as SalariedHourlyMethod)
    : "WEEKLY_HOURS";
  const monthlyHours = raw.monthlyHours == null || raw.monthlyHours === "" ? DEFAULT_MONTHLY_HOURS : Number(raw.monthlyHours);
  if (!Number.isFinite(monthlyHours) || monthlyHours < 1 || monthlyHours > 744) {
    return { ok: false, message: "Hours a month must be between 1 and 744." };
  }
  const leavePay = (LEAVE_PAY_METHODS as readonly string[]).includes(raw.leavePay as string) ? (raw.leavePay as LeavePayMethod) : "NORMAL_DAY";
  const averageWeeks = raw.averageWeeks == null || raw.averageWeeks === "" ? DEFAULT_AVERAGE_WEEKS : Number(raw.averageWeeks);
  if (!Number.isInteger(averageWeeks) || averageWeeks < 1 || averageWeeks > 52) {
    return { ok: false, message: "Weeks to average must be a whole number from 1 to 52." };
  }
  return {
    ok: true,
    version: { from, source, salariedHourly, monthlyHours: Math.round(monthlyHours * 100) / 100, leavePay, averageWeeks },
  };
}

/** Cleans a saved list: valid versions only, one per day, oldest first. */
export function normalizePayRules(value: unknown): PayRulesVersion[] {
  const byDay = new Map<string, PayRulesVersion>();
  for (const entry of Array.isArray(value) ? value : []) {
    const checked = checkPayRulesVersion(entry);
    if (checked.ok) byDay.set(checked.version.from, checked.version);
  }
  return [...byDay.values()].sort((a, b) => a.from.localeCompare(b.from));
}
