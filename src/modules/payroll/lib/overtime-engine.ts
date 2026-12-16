/**
 * Pay engine: works out overtime from hours by day, using one version of the
 * overtime rules (lib/overtime-rules.ts). Client-safe: pure, so the
 * settings page's "Try it", the hours screen and the pay run all use this
 * same calculation.
 *
 * Order, so no hour is counted twice:
 * 1. A public holiday (if there is a holiday rule) pays every hour on that day
 *    by the holiday bands. Those hours are not normal hours.
 * 2. Otherwise a rest day (if there is a rest-day rule) does the same with the
 *    rest-day bands.
 * 3. On other days, hours over the daily limit are daily overtime; the rest
 *    are normal hours.
 * 4. Normal hours over the weekly limit (Monday to Sunday) become weekly
 *    overtime, taken from the end of the week. Hours already counted as
 *    daily overtime are not paid again; they count towards the weekly limit
 *    only when the rules say so (dailyCountsTowardWeek).
 *
 * Days outside the pay period can be passed with `inPeriod: false`: they
 * count towards the week's total but are paid in their own period.
 */
import { fromCents, toCents } from "@/src/modules/payroll/lib/money";
import type { OvertimeBand, OvertimePay, OvertimeVersion, OvertimeWhen } from "@/src/modules/payroll/lib/overtime-rules";

export type HoursDay = {
  /** "YYYY-MM-DD" */
  date: string;
  hours: number;
  /** Holiday name when the day is a public holiday. */
  publicHoliday?: string | null;
  /** False for days only there to complete a week. Default true. */
  inPeriod?: boolean;
};

export type OvertimeLine = {
  ruleId: string;
  when: OvertimeWhen;
  label: string | null;
  bandIndex: number;
  pay: OvertimePay;
  hours: number;
  /** Pay for one hour in this band. */
  perHour: number;
  amount: number;
  /** Where the hours come from, e.g. "Tue 3 Dec: 2 h". */
  reasons: string[];
};

export type OvertimeResult = {
  /** Hours in the period, as entered. */
  totalHours: number;
  /** Paid at the normal rate. */
  normalHours: number;
  overtimeHours: number;
  overtimeAmount: number;
  lines: OvertimeLine[];
};

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

function dayLabel(date: string): string {
  const day = new Date(`${date}T12:00:00Z`);
  return `${DAY_SHORT[day.getUTCDay()]} ${day.getUTCDate()} ${MONTH_SHORT[day.getUTCMonth()]}`;
}

/** The day that starts the date's week, "YYYY-MM-DD": Monday unless `startsOn` (0 = Sunday … 6) says otherwise. */
export function weekStart(date: string, startsOn = 1): string {
  const day = new Date(`${date}T12:00:00Z`);
  const back = (day.getUTCDay() - startsOn + 7) % 7;
  day.setUTCDate(day.getUTCDate() - back);
  return day.toISOString().slice(0, 10);
}

/** Hours in whole units (quarter hours unless the rules say otherwise), so sums stay exact. */
const q = (hours: number, unit = 4) => Math.round(hours * unit);
const h = (units: number, unit = 4) => Math.round((units / unit) * 10000) / 10000;

function hoursShort(units: number, unit = 4): string {
  return `${Math.round(h(units, unit) * 100) / 100} h`;
}

/** Splits `quarters` hours, already `startAt` hours into the bands, over the bands. */
function splitBands(bands: readonly OvertimeBand[], startAt: number, quarters: number, unit = 4): Array<{ bandIndex: number; quarters: number }> {
  const out: Array<{ bandIndex: number; quarters: number }> = [];
  let position = startAt;
  let left = quarters;
  let bandStart = 0;
  for (const [bandIndex, band] of bands.entries()) {
    if (left <= 0) break;
    const size = band.hours === null ? Number.POSITIVE_INFINITY : q(band.hours, unit);
    const bandEnd = bandStart + size;
    if (position < bandEnd) {
      const take = Math.min(left, bandEnd - position);
      out.push({ bandIndex, quarters: take });
      position += take;
      left -= take;
    }
    bandStart = bandEnd;
  }
  // Hours past a last band with a size are paid by that last band.
  if (left > 0 && bands.length > 0) out.push({ bandIndex: bands.length - 1, quarters: left });
  return out;
}

export function calculateOvertime(input: {
  days: readonly HoursDay[];
  hourlyRate: number;
  version: OvertimeVersion | null;
}): OvertimeResult {
  for (const day of input.days) {
    if (!Number.isFinite(day.hours) || day.hours < 0 || day.hours > 24) {
      throw new Error(`Hours on ${day.date} must be between 0 and 24.`);
    }
  }
  const U = input.version?.unitsPerHour ?? 4;
  const W = input.version?.weekStartsOn ?? 1;
  const days = [...input.days].sort((a, b) => a.date.localeCompare(b.date));
  const inPeriod = (day: HoursDay) => day.inPeriod !== false;
  const totalQuarters = days.filter(inPeriod).reduce((sum, day) => sum + q(day.hours, U), 0);
  const rules = input.version?.rules ?? [];
  const rule = (when: OvertimeWhen) => rules.find((candidate) => candidate.when === when) ?? null;
  const holidayRule = rule("PUBLIC_HOLIDAY");
  const restRule = rule("REST_DAY");
  const dayRule = rule("DAY_OVER");
  const weekRule = rule("WEEK_OVER");
  const restDays = new Set(input.version?.restDays ?? []);

  // Collected quarters per rule and band, with reasons.
  const buckets = new Map<string, { when: OvertimeWhen; bandIndex: number; quarters: number; reasons: string[] }>();
  const addTo = (when: OvertimeWhen, bandIndex: number, quarters: number, reason: string) => {
    if (quarters <= 0) return;
    const key = `${when}:${bandIndex}`;
    const bucket = buckets.get(key) ?? { when, bandIndex, quarters: 0, reasons: [] };
    bucket.quarters += quarters;
    bucket.reasons.push(reason);
    buckets.set(key, bucket);
  };

  // Normal quarters per day, before the weekly check, and daily overtime per day.
  const normal = new Map<string, number>();
  const dailyOver = new Map<string, number>();
  for (const day of days) {
    const quarters = q(day.hours, U);
    const premium = day.publicHoliday && holidayRule ? holidayRule : restDays.has(weekday(day.date)) && restRule ? restRule : null;
    if (premium) {
      normal.set(day.date, 0);
      if (!inPeriod(day)) continue;
      const why = premium.when === "PUBLIC_HOLIDAY" ? `${day.publicHoliday}, ${dayLabel(day.date)}` : `Rest day, ${dayLabel(day.date)}`;
      for (const part of splitBands(premium.bands, 0, quarters, U)) addTo(premium.when, part.bandIndex, part.quarters, `${why}: ${hoursShort(part.quarters, U)}`);
      continue;
    }
    const limit = dayRule?.afterHours != null ? q(dayRule.afterHours, U) : Number.POSITIVE_INFINITY;
    const over = Math.max(0, quarters - limit);
    normal.set(day.date, quarters - over);
    if (dayRule) dailyOver.set(day.date, over);
    if (over > 0 && dayRule && inPeriod(day)) {
      for (const part of splitBands(dayRule.bands, 0, over, U)) {
        addTo("DAY_OVER", part.bandIndex, part.quarters, `${dayLabel(day.date)}: ${hoursShort(part.quarters, U)} over ${dayRule.afterHours} h`);
      }
    }
  }

  // Weekly: normal hours past the limit, taken from the end of each week.
  if (weekRule?.afterHours != null) {
    const limit = q(weekRule.afterHours, U);
    const weeks = new Map<string, HoursDay[]>();
    for (const day of days) weeks.set(weekStart(day.date, W), [...(weeks.get(weekStart(day.date, W)) ?? []), day]);
    for (const [start, weekDays] of weeks) {
      const weekNormal = weekDays.reduce((sum, day) => sum + (normal.get(day.date) ?? 0), 0);
      const counted = input.version?.dailyCountsTowardWeek
        ? weekNormal + weekDays.reduce((sum, day) => sum + (dailyOver.get(day.date) ?? 0), 0)
        : weekNormal;
      // Only normal hours can become weekly overtime.
      let excess = Math.min(weekNormal, Math.max(0, counted - limit));
      if (excess === 0) continue;
      // Take from the last day backwards; then band in date order.
      const taken: Array<{ day: HoursDay; quarters: number }> = [];
      for (const day of [...weekDays].reverse()) {
        if (excess <= 0) break;
        const available = normal.get(day.date) ?? 0;
        const take = Math.min(available, excess);
        if (take > 0) {
          normal.set(day.date, available - take);
          taken.unshift({ day, quarters: take });
          excess -= take;
        }
      }
      let position = 0;
      for (const { day, quarters } of taken) {
        const parts = splitBands(weekRule.bands, position, quarters, U);
        position += quarters;
        if (!inPeriod(day)) continue;
        for (const part of parts) {
          addTo("WEEK_OVER", part.bandIndex, part.quarters, `Week of ${dayLabel(start)}, ${dayLabel(day.date)}: ${hoursShort(part.quarters, U)} over ${weekRule.afterHours} h`);
        }
      }
    }
  }

  const order: OvertimeWhen[] = ["DAY_OVER", "WEEK_OVER", "REST_DAY", "PUBLIC_HOLIDAY"];
  const lines: OvertimeLine[] = [...buckets.values()]
    .sort((a, b) => order.indexOf(a.when) - order.indexOf(b.when) || a.bandIndex - b.bandIndex)
    .map((bucket) => {
      const owner = rule(bucket.when)!;
      const pay = owner.bands[bucket.bandIndex]!.pay;
      // One rounding, per line: hours × rate × multiple, or hours × amount.
      // The rate is not rounded first: a daily rate of 155.00 over 8 hours is 19.375 an hour.
      const perHourExact = pay.kind === "MULTIPLIER" ? input.hourlyRate * pay.value : pay.value;
      const amount = fromCents(Math.round((bucket.quarters * Math.round(perHourExact * 10000)) / U / 100));
      return {
        ruleId: owner.id,
        when: bucket.when,
        label: owner.label,
        bandIndex: bucket.bandIndex,
        pay,
        hours: h(bucket.quarters, U),
        perHour: Math.round(perHourExact * 10000) / 10000,
        amount,
        reasons: bucket.reasons,
      };
    });
  const overtimeQuarters = lines.reduce((sum, line) => sum + q(line.hours, U), 0);
  return {
    totalHours: h(totalQuarters, U),
    normalHours: h(totalQuarters - overtimeQuarters, U),
    overtimeHours: h(overtimeQuarters, U),
    overtimeAmount: fromCents(lines.reduce((sum, line) => sum + toCents(line.amount), 0)),
    lines,
  };
}
