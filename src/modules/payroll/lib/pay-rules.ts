/**
 * Pay rules: the organisation's choices for how pay is worked out where the
 * law or practice can differ, by the date they apply (Settings → Statutory
 * rates → Pay rules). Until someone saves one, the defaults below are used.
 * They are starting choices, not confirmed law: change them to fit.
 * Client-safe: pure.
 */

import { DEFAULT_SEVERANCE, checkSeveranceRule, type SeveranceRule } from "@/src/modules/payroll/lib/severance";

/** How a monthly salary becomes an hourly rate. */
export const SALARIED_HOURLY_METHODS = ["WEEKLY_HOURS", "MONTHLY_HOURS", "WORKING_DAYS"] as const;
export type SalariedHourlyMethod = (typeof SALARIED_HOURLY_METHODS)[number];

/** How a day of paid leave is paid to someone paid by the hour. */
export const LEAVE_PAY_METHODS = ["NORMAL_DAY", "AVERAGE_DAY"] as const;
export type LeavePayMethod = (typeof LEAVE_PAY_METHODS)[number];

/** How a month someone works only part of is paid. */
export const PART_MONTH_METHODS = ["CALENDAR_DAYS", "WORKING_DAYS", "THIRTY_DAY"] as const;
export type PartMonthMethod = (typeof PART_MONTH_METHODS)[number];

/** How a day of unpaid leave is taken off a monthly salary. */
export const UNPAID_LEAVE_METHODS = ["CALENDAR_DAYS", "WORKING_DAYS", "HOURS"] as const;
export type UnpaidLeaveMethod = (typeof UNPAID_LEAVE_METHODS)[number];

/** What happens when more PAYE was taken this year than is due. */
export const PAYE_REFUND_METHODS = ["NONE", "IN_PAYROLL"] as const;
export type PayeRefundMethod = (typeof PAYE_REFUND_METHODS)[number];

/**
 * A limit on loans and other deductions (not PAYE, NIS or Health Surcharge):
 * none, a share of pay after those, or a take-home amount always left.
 */
export const DEDUCTION_LIMIT_METHODS = ["NONE", "SHARE_OF_PAY", "MINIMUM_NET"] as const;
export type DeductionLimitMethod = (typeof DEDUCTION_LIMIT_METHODS)[number];

/**
 * Back pay (pay owed for months already paid): taxed when it is paid, as a
 * line on the next regular payslip, or for the month it is for, on a
 * correction run that works that month out again.
 */
export const BACK_PAY_METHODS = ["WHEN_PAID", "FOR_MONTH"] as const;
export type BackPayMethod = (typeof BACK_PAY_METHODS)[number];

export const BACK_PAY_LABEL: Record<BackPayMethod, string> = {
  WHEN_PAID:
    "Taxed when paid: it goes on the next regular payslip as Back pay for the month, with PAYE, NIS and Health Surcharge worked out in that month and year",
  FOR_MONTH:
    "Taxed for the month it is for: a correction run works that month out again, so last year's back pay changes last year's figures",
};

/**
 * Unpaid leave and leave at reduced pay: taken off before PAYE, NIS and
 * Health Surcharge (a minus line under earnings, so tax is on what is paid),
 * or after them (a deduction, the way it was before v0.165.0).
 */
export const UNPAID_LEAVE_TAX_METHODS = ["BEFORE_TAX", "AFTER_TAX"] as const;
export type UnpaidLeaveTaxMethod = (typeof UNPAID_LEAVE_TAX_METHODS)[number];

export const UNPAID_LEAVE_TAX_LABEL: Record<UnpaidLeaveTaxMethod, string> = {
  BEFORE_TAX: "Before tax: it lowers the pay PAYE, NIS and Health Surcharge are worked out on, and shows as a minus line under earnings",
  AFTER_TAX: "After tax: PAYE, NIS and Health Surcharge are worked out on the full pay, and it comes off as a deduction",
};

/** PAYE for someone who started work here during the tax year. */
export const MID_YEAR_PAYE_METHODS = ["EMPLOYED_MONTHS", "FULL_YEAR"] as const;
export type MidYearPayeMethod = (typeof MID_YEAR_PAYE_METHODS)[number];

export const MID_YEAR_PAYE_LABEL: Record<MidYearPayeMethod, string> = {
  EMPLOYED_MONTHS: "Count only the months they work here: the year's pay is what was paid so far plus this month's pay for each month left",
  FULL_YEAR: "Like everyone else: this month's pay as if it were paid all year",
};

/** PAYE on a one-off bonus. */
export const BONUS_TAX_METHODS = ["AS_MONTHLY_PAY", "COUNT_ONCE"] as const;
export type BonusTaxMethod = (typeof BONUS_TAX_METHODS)[number];

export const BONUS_TAX_LABEL: Record<BonusTaxMethod, string> = {
  AS_MONTHLY_PAY: "Like the rest of the month's pay: the bonus month is taxed as if they earned that much every month, which can take more than the year's tax",
  COUNT_ONCE: "Count the bonus once: the tax on it is the year's tax with the bonus, less the year's tax without it, all taken in the month it is paid",
};

/** NIS taken off for the PAYE estimate before any NIS has been paid this year. */
export const NIS_ESTIMATE_METHODS = ["WEEKLY_52", "WEEKS_EMPLOYED"] as const;
export type NisEstimateMethod = (typeof NIS_ESTIMATE_METHODS)[number];

export const NIS_ESTIMATE_LABEL: Record<NisEstimateMethod, string> = {
  WEEKLY_52: "The weekly NIS × 52",
  WEEKS_EMPLOYED: "The weekly NIS × the Mondays they are employed this year",
};

/** Which weeks of a pay period count for NIS and Health Surcharge. */
export const NIS_WEEK_METHODS = ["MONDAYS", "ANY_DAY"] as const;
export type NisWeekMethod = (typeof NIS_WEEK_METHODS)[number];

export const NIS_WEEK_LABEL: Record<NisWeekMethod, string> = {
  MONDAYS: "Mondays employed: a week counts when the person is employed on its Monday",
  ANY_DAY: "Any day employed: a week (Monday to Sunday) counts when the person is employed on any day of it; it belongs to the period its Monday is in",
};

/** What pay picks the NIS earnings class. */
export const NIS_CLASS_METHODS = ["PERIOD_PAY", "WEEKLY_PAY"] as const;
export type NisClassMethod = (typeof NIS_CLASS_METHODS)[number];

export const NIS_CLASS_LABEL: Record<NisClassMethod, string> = {
  PERIOD_PAY: "The period's pay: what is paid this month, part months included, against the monthly earnings bands",
  WEEKLY_PAY: "Pay per week: this period's pay ÷ its NIS weeks, against the same bands as a weekly amount (× 52 ÷ 12)",
};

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
  partMonth: PartMonthMethod;
  unpaidLeave: UnpaidLeaveMethod;
  /** Unpaid leave also takes the allowances' share, not only base salary. */
  unpaidLeaveAllowances: boolean;
  payeRefund: PayeRefundMethod;
  /** Tax-free limit a month for a travelling allowance with a dispensation. */
  travelLimit: number;
  deductionLimit: DeductionLimitMethod;
  /** Most of pay after PAYE, NIS and Health Surcharge other deductions may take, in %, for SHARE_OF_PAY. */
  deductionLimitPercent: number;
  /** Take-home always left, in TT$, for MINIMUM_NET. */
  deductionMinimumNet: number;
  /** Severance pay on retrenchment (Retrenchment and Severance Benefits Act defaults). */
  severance: SeveranceRule;
  backPay: BackPayMethod;
  unpaidLeaveTax: UnpaidLeaveTaxMethod;
  midYearPaye: MidYearPayeMethod;
  bonusTax: BonusTaxMethod;
  nisEstimate: NisEstimateMethod;
  nisWeeks: NisWeekMethod;
  nisClass: NisClassMethod;
  /** NIS, PAYE and Health Surcharge for a month are due on this day of the next month. */
  filingDueDay: number;
  /** TD4s for a year are due on this day of the next year, "MM-DD". */
  td4Due: string;
  /** A time sheet day over this many hours asks to be confirmed. */
  longDayHours: number;
  /** Payroll and HR are reminded when a gratuity contract ends within these days. */
  gratuityReminderDays: number[];
  /** NIS sickness benefit: days of an illness it does not pay (extended sick leave estimates). */
  nisSickWaitingDays: number;
  /** NIS sickness benefit: share of average weekly insurable earnings, in %. */
  nisSickBenefitPercent: number;
  /** NIS sickness benefit: days from the first sick day to claim it. */
  nisSickClaimDays: number;
};

export const PAY_RULES_SETTING_CODE = "payroll.payRules";

/** 40 hours × 52 weeks ÷ 12 months. */
export const DEFAULT_MONTHLY_HOURS = 173.33;
export const DEFAULT_AVERAGE_WEEKS = 13;
/** Inland Revenue: a travelling dispensation is not granted above $1,500 a month. */
export const DEFAULT_TRAVEL_LIMIT = 1_500;
export const DEFAULT_DEDUCTION_LIMIT_PERCENT = 50;
export const DEFAULT_DEDUCTION_MINIMUM_NET = 0;
/** BIR and NIS Board: the 15th of the next month. */
export const DEFAULT_FILING_DUE_DAY = 15;
/** BIR: TD4s by 28 February of the next year. */
export const DEFAULT_TD4_DUE = "02-28";
export const DEFAULT_LONG_DAY_HOURS = 16;
export const DEFAULT_GRATUITY_REMINDER_DAYS: readonly number[] = [30, 60, 90];
/** NIS sickness benefit defaults, to be confirmed with NIBTT: 3 waiting days, 60%, claim within 7 days. */
export const DEFAULT_NIS_SICK_WAITING_DAYS = 3;
export const DEFAULT_NIS_SICK_BENEFIT_PERCENT = 60;
export const DEFAULT_NIS_SICK_CLAIM_DAYS = 7;

/** The day a month's NIS, PAYE and Health Surcharge are due ("YYYY-MM" → "YYYY-MM-DD"). */
export function monthlyDueDate(periodKey: string, dueDay: number = DEFAULT_FILING_DUE_DAY): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(periodKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const day = Math.min(Math.max(1, Math.trunc(dueDay)), last);
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The day a year's TD4s are due (the next year), a 29 February kept to 28 in a common year. */
export function td4DueOn(incomeYear: number, due: string = DEFAULT_TD4_DUE): string {
  const [month, day] = due.split("-").map(Number) as [number, number];
  const year = incomeYear + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/**
 * Which gratuity reminder a contract ending in `daysUntil` days is in: the
 * smallest window it fits ("30-day"), "overdue" once ended, or null when it
 * is further off than the widest window. `nearest` marks the closest window.
 */
export function gratuityReminderWindow(daysUntil: number, days: readonly number[]): { label: string; nearest: boolean } | null {
  if (daysUntil < 0) return { label: "overdue", nearest: true };
  const sorted = [...days].sort((a, b) => a - b);
  const fit = sorted.find((day) => daysUntil <= day);
  if (fit == null) return null;
  return { label: `${fit}-day`, nearest: fit === sorted[0] };
}

function checkGratuityReminderDays(value: unknown): { ok: true; days: number[] } | { ok: false; message: string } {
  if (value == null || value === "") return { ok: true, days: [...DEFAULT_GRATUITY_REMINDER_DAYS] };
  const list = Array.isArray(value) ? value : String(value).split(/[\s,]+/).filter(Boolean);
  const days = list.map(Number);
  if (days.length === 0 || days.length > 6 || days.some((day) => !Number.isInteger(day) || day < 1 || day > 365)) {
    return { ok: false, message: "Gratuity reminders: up to 6 whole numbers of days, each from 1 to 365." };
  }
  return { ok: true, days: [...new Set(days)].sort((a, b) => a - b) };
}

export const PAY_RULES_DEFAULT: readonly PayRulesVersion[] = [
  {
    from: "2015-01-01",
    source: null,
    salariedHourly: "WEEKLY_HOURS",
    monthlyHours: DEFAULT_MONTHLY_HOURS,
    leavePay: "NORMAL_DAY",
    averageWeeks: DEFAULT_AVERAGE_WEEKS,
    partMonth: "CALENDAR_DAYS",
    unpaidLeave: "CALENDAR_DAYS",
    unpaidLeaveAllowances: false,
    payeRefund: "NONE",
    travelLimit: DEFAULT_TRAVEL_LIMIT,
    deductionLimit: "NONE",
    deductionLimitPercent: DEFAULT_DEDUCTION_LIMIT_PERCENT,
    deductionMinimumNet: DEFAULT_DEDUCTION_MINIMUM_NET,
    severance: DEFAULT_SEVERANCE,
    backPay: "WHEN_PAID",
    // Owner's choice 2026-12-17: unpaid leave comes off before tax.
    unpaidLeaveTax: "BEFORE_TAX",
    midYearPaye: "EMPLOYED_MONTHS",
    bonusTax: "AS_MONTHLY_PAY",
    nisEstimate: "WEEKLY_52",
    nisWeeks: "MONDAYS",
    nisClass: "PERIOD_PAY",
    filingDueDay: DEFAULT_FILING_DUE_DAY,
    td4Due: DEFAULT_TD4_DUE,
    longDayHours: DEFAULT_LONG_DAY_HOURS,
    gratuityReminderDays: [...DEFAULT_GRATUITY_REMINDER_DAYS],
    nisSickWaitingDays: DEFAULT_NIS_SICK_WAITING_DAYS,
    nisSickBenefitPercent: DEFAULT_NIS_SICK_BENEFIT_PERCENT,
    nisSickClaimDays: DEFAULT_NIS_SICK_CLAIM_DAYS,
  },
];

export const DEDUCTION_LIMIT_LABEL: Record<DeductionLimitMethod, string> = {
  NONE: "No limit: take every deduction in full",
  SHARE_OF_PAY: "A share of pay: loans and other deductions take at most a share of pay after PAYE, NIS and Health Surcharge",
  MINIMUM_NET: "A take-home amount: always leave at least this much to be paid",
};

export const PAYE_REFUND_LABEL: Record<PayeRefundMethod, string> = {
  NONE: "Don't refund in payroll: stop taking PAYE and flag it (the employee claims it back from the Board)",
  IN_PAYROLL: "Refund in payroll: give back what was taken too much, as a minus PAYE line on the payslip",
};

export const PART_MONTH_LABEL: Record<PartMonthMethod, string> = {
  CALENDAR_DAYS: "By calendar days: days employed ÷ days in the month",
  WORKING_DAYS: "By working days: Monday to Friday employed ÷ Monday to Friday in the month",
  THIRTY_DAY: "On a 30-day month: days employed ÷ 30 (a full month is always a full month)",
};

export const UNPAID_LEAVE_LABEL: Record<UnpaidLeaveMethod, string> = {
  CALENDAR_DAYS: "By calendar days: salary ÷ days in the month × days of leave, weekends included",
  WORKING_DAYS: "By working days: salary ÷ Monday to Friday in the month × days of leave charged",
  HOURS: "By hours: the hourly rate (above) × hours in a day × days of leave charged",
};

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

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/** Monday to Friday from `from` to `to`, inclusive ("YYYY-MM-DD"). */
export function weekdaysBetween(from: string, to: string): number {
  let count = 0;
  for (let day = dayNumber(from); day <= dayNumber(to); day += 1) {
    const weekday = new Date(day * 86_400_000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

const calendarDays = (from: string, to: string) => Math.max(0, dayNumber(to) - dayNumber(from) + 1);

/**
 * How much of a month each part is paid, by the chosen method. `parts` are
 * the stretches someone is paid in the period, in order, not overlapping.
 * Returns each part's share (exact, not rounded) and what was counted.
 */
export function partMonthShares(
  method: PartMonthMethod,
  period: { start: string; end: string },
  parts: ReadonlyArray<{ start: string; end: string }>,
): { shares: number[]; counted: number[]; of: number; unit: string } {
  const periodDays = calendarDays(period.start, period.end);
  if (method === "WORKING_DAYS") {
    const of = weekdaysBetween(period.start, period.end);
    const counted = parts.map((part) => weekdaysBetween(part.start, part.end));
    return { shares: counted.map((days) => (of > 0 ? days / of : 0)), counted, of, unit: "working days" };
  }
  const days = parts.map((part) => calendarDays(part.start, part.end));
  if (method === "THIRTY_DAY") {
    const total = days.reduce((sum, value) => sum + value, 0);
    // A whole month pays in full, whatever its length; otherwise days ÷ 30, at most a month.
    const whole = total >= periodDays ? 1 : Math.min(total, 30) / 30;
    const shares = days.map((value) => (total > 0 ? (whole * value) / total : 0));
    return { shares, counted: shares.map((share) => Math.round(share * 30 * 100) / 100), of: 30, unit: "days of a 30-day month" };
  }
  return { shares: days.map((value) => (periodDays > 0 ? value / periodDays : 0)), counted: days, of: periodDays, unit: "calendar days" };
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
  const partMonth = (PART_MONTH_METHODS as readonly string[]).includes(raw.partMonth as string) ? (raw.partMonth as PartMonthMethod) : "CALENDAR_DAYS";
  const unpaidLeave = (UNPAID_LEAVE_METHODS as readonly string[]).includes(raw.unpaidLeave as string)
    ? (raw.unpaidLeave as UnpaidLeaveMethod)
    : "CALENDAR_DAYS";
  const unpaidLeaveAllowances = raw.unpaidLeaveAllowances === true;
  const payeRefund = (PAYE_REFUND_METHODS as readonly string[]).includes(raw.payeRefund as string)
    ? (raw.payeRefund as PayeRefundMethod)
    : "NONE";
  const travelLimit = raw.travelLimit == null || raw.travelLimit === "" ? DEFAULT_TRAVEL_LIMIT : Number(raw.travelLimit);
  if (!Number.isFinite(travelLimit) || travelLimit < 0 || travelLimit > 100_000) {
    return { ok: false, message: "The travelling allowance limit must be between 0 and 100,000." };
  }
  const deductionLimit = (DEDUCTION_LIMIT_METHODS as readonly string[]).includes(raw.deductionLimit as string)
    ? (raw.deductionLimit as DeductionLimitMethod)
    : "NONE";
  const deductionLimitPercent =
    raw.deductionLimitPercent == null || raw.deductionLimitPercent === "" ? DEFAULT_DEDUCTION_LIMIT_PERCENT : Number(raw.deductionLimitPercent);
  if (!Number.isFinite(deductionLimitPercent) || deductionLimitPercent < 0 || deductionLimitPercent > 100) {
    return { ok: false, message: "The share of pay deductions may take must be between 0 and 100%." };
  }
  const deductionMinimumNet =
    raw.deductionMinimumNet == null || raw.deductionMinimumNet === "" ? DEFAULT_DEDUCTION_MINIMUM_NET : Number(raw.deductionMinimumNet);
  if (!Number.isFinite(deductionMinimumNet) || deductionMinimumNet < 0 || deductionMinimumNet > 1_000_000) {
    return { ok: false, message: "The take-home amount must be between 0 and 1,000,000." };
  }
  const severance = checkSeveranceRule(raw.severance);
  if (!severance.ok) return severance;
  const backPay = (BACK_PAY_METHODS as readonly string[]).includes(raw.backPay as string) ? (raw.backPay as BackPayMethod) : "WHEN_PAID";
  const pick = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
    (list as readonly string[]).includes(value as string) ? (value as T) : fallback;
  const filingDueDay = raw.filingDueDay == null || raw.filingDueDay === "" ? DEFAULT_FILING_DUE_DAY : Number(raw.filingDueDay);
  if (!Number.isInteger(filingDueDay) || filingDueDay < 1 || filingDueDay > 31) {
    return { ok: false, message: "The monthly filing day must be a day of the month, 1 to 31." };
  }
  const td4Due = raw.td4Due == null || raw.td4Due === "" ? DEFAULT_TD4_DUE : String(raw.td4Due).trim();
  const td4Match = /^(\d{2})-(\d{2})$/.exec(td4Due);
  if (!td4Match || Number(td4Match[1]) < 1 || Number(td4Match[1]) > 12 || Number(td4Match[2]) < 1 || Number(td4Match[2]) > new Date(Date.UTC(2028, Number(td4Match[1]), 0)).getUTCDate()) {
    return { ok: false, message: "The TD4 due date must be a day of the year, such as 02-28." };
  }
  const longDayHours = raw.longDayHours == null || raw.longDayHours === "" ? DEFAULT_LONG_DAY_HOURS : Number(raw.longDayHours);
  if (!Number.isFinite(longDayHours) || longDayHours < 1 || longDayHours > 24) {
    return { ok: false, message: "A long day must be between 1 and 24 hours." };
  }
  const reminders = checkGratuityReminderDays(raw.gratuityReminderDays);
  if (!reminders.ok) return reminders;
  const whole = (value: unknown, fallback: number) => (value == null || value === "" ? fallback : Number(value));
  const nisSickWaitingDays = whole(raw.nisSickWaitingDays, DEFAULT_NIS_SICK_WAITING_DAYS);
  if (!Number.isInteger(nisSickWaitingDays) || nisSickWaitingDays < 0 || nisSickWaitingDays > 30) return { ok: false, message: "NIS sickness waiting days must be a whole number from 0 to 30." };
  const nisSickBenefitPercent = whole(raw.nisSickBenefitPercent, DEFAULT_NIS_SICK_BENEFIT_PERCENT);
  if (!Number.isFinite(nisSickBenefitPercent) || nisSickBenefitPercent < 0 || nisSickBenefitPercent > 100) return { ok: false, message: "The NIS sickness benefit must be from 0 to 100%." };
  const nisSickClaimDays = whole(raw.nisSickClaimDays, DEFAULT_NIS_SICK_CLAIM_DAYS);
  if (!Number.isInteger(nisSickClaimDays) || nisSickClaimDays < 1 || nisSickClaimDays > 365) return { ok: false, message: "Days to claim NIS sickness benefit must be a whole number from 1 to 365." };
  return {
    ok: true,
    version: {
      from,
      source,
      salariedHourly,
      monthlyHours: Math.round(monthlyHours * 100) / 100,
      leavePay,
      averageWeeks,
      partMonth,
      unpaidLeave,
      unpaidLeaveAllowances,
      payeRefund,
      travelLimit: Math.round(travelLimit * 100) / 100,
      deductionLimit,
      deductionLimitPercent: Math.round(deductionLimitPercent * 100) / 100,
      deductionMinimumNet: Math.round(deductionMinimumNet * 100) / 100,
      severance: severance.rule,
      backPay,
      unpaidLeaveTax: pick(UNPAID_LEAVE_TAX_METHODS, raw.unpaidLeaveTax, "BEFORE_TAX"),
      midYearPaye: pick(MID_YEAR_PAYE_METHODS, raw.midYearPaye, "EMPLOYED_MONTHS"),
      bonusTax: pick(BONUS_TAX_METHODS, raw.bonusTax, "AS_MONTHLY_PAY"),
      nisEstimate: pick(NIS_ESTIMATE_METHODS, raw.nisEstimate, "WEEKLY_52"),
      nisWeeks: pick(NIS_WEEK_METHODS, raw.nisWeeks, "MONDAYS"),
      nisClass: pick(NIS_CLASS_METHODS, raw.nisClass, "PERIOD_PAY"),
      filingDueDay,
      td4Due,
      longDayHours: Math.round(longDayHours * 100) / 100,
      gratuityReminderDays: reminders.days,
      nisSickWaitingDays,
      nisSickBenefitPercent: Math.round(nisSickBenefitPercent * 100) / 100,
      nisSickClaimDays,
    },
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
