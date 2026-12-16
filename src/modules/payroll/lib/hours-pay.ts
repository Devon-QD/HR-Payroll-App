/**
 * Pay engine: approved hours → payslip earnings for daily-paid and
 * hourly-paid contracts. Normal hours are paid at the contract rate (a daily
 * rate is spread over the normal day's hours); overtime comes from the
 * overtime rules in force on each day (lib/overtime-engine.ts).
 * Client-safe: pure.
 */
import { formatDisplayDate } from "@/src/lib/format";
import { fromCents, toCents } from "@/src/modules/payroll/lib/money";
import { calculateOvertime, type HoursDay, type OvertimeLine } from "@/src/modules/payroll/lib/overtime-engine";
import { overtimeVersionOn, type OvertimeVersion } from "@/src/modules/payroll/lib/overtime-rules";
import { DEFAULT_HOURS_PER_DAY, type PayBasis } from "@/src/modules/payroll/lib/pay-basis";
import type { LeaveDay } from "@/src/modules/payroll/lib/time-off-pay";

export type HoursSegment = {
  /** "YYYY-MM-DD", inclusive. */
  startDate: string;
  endDate: string;
  basis: Exclude<PayBasis, "SALARIED">;
  /** Per day or per hour, as the contract says. */
  rate: number;
  hoursPerDay: number | null;
  jobTitle: string;
  /** False when the contract pays no overtime: every hour at the normal rate. */
  overtimePaid?: boolean;
};

export type HoursEarning = {
  label: string;
  amount: number;
  code: "BASE_SALARY" | "OVERTIME";
  detail: string;
};

export type HoursPayResult = {
  earnings: HoursEarning[];
  normalHours: number;
  overtimeHours: number;
  /** Days of paid leave paid (part days count as parts). */
  leaveDays: number;
  /** Public holidays not worked that are paid as a normal day. */
  holidayDays: number;
  /** Things to check, in plain words. */
  warnings: string[];
  /** Entered days no segment covers (no contract, or a monthly contract). */
  unpaidDays: string[];
};

const OVERTIME_NAME: Record<OvertimeLine["when"], string> = {
  DAY_OVER: "Overtime",
  WEEK_OVER: "Overtime (weekly)",
  REST_DAY: "Rest day work",
  PUBLIC_HOLIDAY: "Public holiday work",
};

const money2 = (value: number) => value.toFixed(2);

/** The hourly rate a segment pays: the hourly rate, or the daily rate over the normal day. */
export function segmentHourlyRate(segment: HoursSegment): number {
  if (segment.basis === "HOURLY") return segment.rate;
  const hours = segment.hoursPerDay && segment.hoursPerDay > 0 ? segment.hoursPerDay : DEFAULT_HOURS_PER_DAY;
  return segment.rate / hours;
}

/**
 * Earnings for the period's approved hours.
 *
 * Days are grouped by contract segment and by the overtime rules in force
 * that day. Each group is worked out with every other day as context, so
 * the weekly limit always counts the whole week and no hour is paid twice.
 */
export function hoursPay(input: {
  /** Approved hours in the period. */
  days: readonly Omit<HoursDay, "inPeriod">[];
  /** Approved days before the period in the same week as its first days. */
  contextDays?: readonly Omit<HoursDay, "inPeriod">[];
  segments: readonly HoursSegment[];
  overtime: readonly OvertimeVersion[];
  /** Approved paid leave in the period (lib/time-off-pay.ts). */
  leave?: readonly LeaveDay[];
  /** Public holidays in the period, from the shared list. */
  holidays?: ReadonlyArray<{ date: string; name: string }>;
  /**
   * When the pay rules pay leave as an average day: the hours of an average
   * day worked over the last `weeks` weeks. Absent: a normal day.
   */
  leaveDayHours?: { hours: number; weeks: number } | null;
}): HoursPayResult {
  const segmentOf = (date: string) => input.segments.findIndex((segment) => segment.startDate <= date && segment.endDate >= date);
  const groups = new Map<string, { segment: number; version: OvertimeVersion | null; dates: Set<string> }>();
  const unpaidDays: string[] = [];
  for (const day of input.days) {
    if (day.hours <= 0) continue;
    const segment = segmentOf(day.date);
    if (segment < 0) {
      unpaidDays.push(day.date);
      continue;
    }
    const version = overtimeVersionOn(input.overtime, day.date);
    const key = `${segment}:${version?.from ?? "none"}`;
    const group = groups.get(key) ?? { segment, version, dates: new Set<string>() };
    group.dates.add(day.date);
    groups.set(key, group);
  }

  const paidDays = input.days.filter((day) => day.hours > 0 && segmentOf(day.date) >= 0);
  const earnings: HoursEarning[] = [];
  // Summed in hundredths of an hour, which every hours unit fits.
  let normalQuarters = 0;
  let overtimeQuarters = 0;
  const ordered = [...groups.values()].sort((a, b) => a.segment - b.segment || (a.version?.from ?? "").localeCompare(b.version?.from ?? ""));
  for (const group of ordered) {
    const segment = input.segments[group.segment]!;
    const hourlyRate = segmentHourlyRate(segment);
    const result = calculateOvertime({
      days: [
        ...(input.contextDays ?? []).map((day) => ({ ...day, inPeriod: false })),
        ...paidDays.map((day) => ({ ...day, inPeriod: group.dates.has(day.date) })),
      ],
      hourlyRate,
      // A contract with no paid overtime: the same days and rest days, no overtime rules.
      version: segment.overtimePaid === false && group.version ? { ...group.version, rules: [] } : group.version,
    });
    normalQuarters += Math.round(result.normalHours * 100);
    overtimeQuarters += Math.round(result.overtimeHours * 100);
    const days = [...group.dates].sort();
    const span =
      ordered.length > 1 ? ` (${formatDisplayDate(days[0]!)} to ${formatDisplayDate(days.at(-1)!)})` : "";
    if (result.normalHours > 0) {
      // One rounding: normal hours × rate, or days × the daily rate.
      const amountCents =
        segment.basis === "HOURLY"
          ? Math.round(result.normalHours * toCents(segment.rate))
          : Math.round((result.normalHours * toCents(segment.rate)) / (segment.hoursPerDay && segment.hoursPerDay > 0 ? segment.hoursPerDay : DEFAULT_HOURS_PER_DAY));
      const perDay = segment.hoursPerDay && segment.hoursPerDay > 0 ? segment.hoursPerDay : DEFAULT_HOURS_PER_DAY;
      const fullDays = result.normalHours / perDay;
      earnings.push({
        label: `${segment.basis === "DAILY" ? "Days worked" : "Hours worked"} — ${segment.jobTitle}${span}`,
        amount: fromCents(amountCents),
        code: "BASE_SALARY",
        detail:
          segment.basis === "HOURLY"
            ? `${result.normalHours} h × ${money2(segment.rate)} an hour`
            : Number.isInteger(fullDays)
              ? `${fullDays} ${fullDays === 1 ? "day" : "days"} × ${money2(segment.rate)} a day`
              : `${result.normalHours} h at ${money2(segment.rate)} a day of ${perDay} h`,
      });
    }
    for (const line of result.lines) {
      const pay = line.pay.kind === "MULTIPLIER" ? `${line.pay.value}×` : `${money2(line.pay.value)} an hour`;
      earnings.push({
        label: `${line.label ?? OVERTIME_NAME[line.when]} ${pay}${span}`,
        amount: line.amount,
        code: "OVERTIME",
        detail: `${line.hours} h × ${money2(line.perHour)} · ${line.reasons.join("; ")}`,
      });
    }
  }
  const timeOff = timeOffPay(input, ordered.length > 1 || input.segments.length > 1);
  return {
    earnings: [...earnings, ...timeOff.earnings],
    normalHours: normalQuarters / 100,
    overtimeHours: overtimeQuarters / 100,
    leaveDays: timeOff.leaveDays,
    holidayDays: timeOff.holidayDays,
    warnings: timeOff.warnings,
    unpaidDays,
  };
}

const hoursPerDayOf = (segment: HoursSegment) => (segment.hoursPerDay && segment.hoursPerDay > 0 ? segment.hoursPerDay : DEFAULT_HOURS_PER_DAY);

/** A normal day's pay for a segment, in cents, unrounded. */
const dayPayCents = (segment: HoursSegment) =>
  segment.basis === "DAILY" ? toCents(segment.rate) : segment.rate * 100 * hoursPerDayOf(segment);

const dayCount = (days: number) => `${Math.round(days * 100) / 100} ${days === 1 ? "day" : "days"}`;

/**
 * Paid leave and unworked public holidays, each paid as a normal day at the
 * contract rate. Neither counts towards overtime: they are not hours worked.
 * A day with hours entered pays the hours instead.
 */
function timeOffPay(
  input: Parameters<typeof hoursPay>[0],
  split: boolean,
): { earnings: HoursEarning[]; leaveDays: number; holidayDays: number; warnings: string[] } {
  const worked = new Map(input.days.filter((day) => day.hours > 0).map((day) => [day.date, day.hours]));
  const segmentOf = (date: string) => input.segments.find((segment) => segment.startDate <= date && segment.endDate >= date) ?? null;
  const warnings: string[] = [];
  const groups = new Map<string, { segment: HoursSegment; kind: "leave" | "holiday"; name: string; days: number; dates: string[] }>();
  const add = (segment: HoursSegment, kind: "leave" | "holiday", name: string, date: string, days: number) => {
    const key = `${input.segments.indexOf(segment)}:${kind}:${name}`;
    const group = groups.get(key) ?? { segment, kind, name, days: 0, dates: [] };
    group.days += days;
    group.dates.push(date);
    groups.set(key, group);
  };

  // An hourly-paid leave day: the normal day, or the average day when the pay rules say so.
  const average = input.leaveDayHours && input.leaveDayHours.hours > 0 ? input.leaveDayHours : null;
  const leaveHours = (segment: HoursSegment) => (segment.basis === "HOURLY" && average ? average.hours : hoursPerDayOf(segment));

  for (const day of input.leave ?? []) {
    const segment = segmentOf(day.date);
    if (!segment) continue;
    if (worked.has(day.date)) {
      warnings.push(`${formatDisplayDate(day.date)}: hours are entered on a day of ${day.name}, so the hours are paid, not the leave.`);
      continue;
    }
    // Leave counted in hours pays those hours.
    const days = day.days ?? Math.min(1, (day.hours ?? 0) / leaveHours(segment));
    if (days > 0) add(segment, "leave", day.name, day.date, days);
  }

  for (const holiday of input.holidays ?? []) {
    const segment = segmentOf(holiday.date);
    const version = overtimeVersionOn(input.overtime, holiday.date);
    if (!segment || !version?.holidayPay || worked.has(holiday.date)) continue;
    const weekday = new Date(`${holiday.date}T12:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6 || version.restDays.includes(weekday)) continue;
    if ((input.leave ?? []).some((day) => day.date === holiday.date)) continue;
    add(segment, "holiday", holiday.name, holiday.date, 1);
  }

  const earnings: HoursEarning[] = [];
  let leaveDays = 0;
  let holidayDays = 0;
  for (const group of groups.values()) {
    const { segment } = group;
    const span = split ? ` — ${segment.jobTitle}` : "";
    const leaveDay = group.kind === "leave" && segment.basis === "HOURLY" && average;
    const dayHours = leaveDay ? average.hours : hoursPerDayOf(segment);
    // One rounding per line.
    const amount = fromCents(Math.round(group.days * (segment.basis === "DAILY" ? dayPayCents(segment) : segment.rate * 100 * dayHours)));
    const rate =
      segment.basis === "DAILY"
        ? `${money2(segment.rate)} a day`
        : `${Math.round(dayHours * 100) / 100} h${leaveDay ? ` (average day, last ${average.weeks} weeks)` : ""} × ${money2(segment.rate)} an hour`;
    if (group.kind === "leave") {
      leaveDays += group.days;
      earnings.push({
        label: `Paid leave: ${group.name}${span}`,
        amount,
        code: "BASE_SALARY",
        detail: `${dayCount(group.days)} × ${rate}`,
      });
    } else {
      holidayDays += group.days;
      earnings.push({
        label: `Public holiday pay: ${group.name}${span}`,
        amount,
        code: "BASE_SALARY",
        detail: `${formatDisplayDate(group.dates[0]!)}, not worked: ${dayCount(group.days)} × ${rate}`,
      });
    }
  }
  return { earnings, leaveDays, holidayDays, warnings };
}

/** "2026-12" for the month a period starts in. */
export function monthPeriodKey(periodStart: Date | string): string {
  const iso = typeof periodStart === "string" ? periodStart : periodStart.toISOString();
  return iso.slice(0, 7);
}

/** "Hours for December 2026 are not approved yet." */
export function hoursNotApprovedReason(periodKey: string): string {
  const [year, month] = periodKey.split("-").map(Number);
  const name = new Date(Date.UTC(year!, month! - 1, 1)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return `Hours for ${name} ${year} are not approved yet.`;
}

export const HOURS_NOT_APPROVED = /^Hours for .+ are not approved yet\.$/;
