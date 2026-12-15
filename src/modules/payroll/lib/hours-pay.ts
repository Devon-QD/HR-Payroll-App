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

export type HoursSegment = {
  /** "YYYY-MM-DD", inclusive. */
  startDate: string;
  endDate: string;
  basis: Exclude<PayBasis, "SALARIED">;
  /** Per day or per hour, as the contract says. */
  rate: number;
  hoursPerDay: number | null;
  jobTitle: string;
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
      version: group.version,
    });
    normalQuarters += Math.round(result.normalHours * 4);
    overtimeQuarters += Math.round(result.overtimeHours * 4);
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
  return { earnings, normalHours: normalQuarters / 4, overtimeHours: overtimeQuarters / 4, unpaidDays };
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
