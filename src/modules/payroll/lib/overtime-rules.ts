/**
 * Pay engine: overtime rules, kept by date (Settings → Statutory rates →
 * Overtime). Each version says when overtime starts and what it pays, in
 * bands: "the first 4 hours at 1.5×, the next 4 at 2×, after that 3×". A
 * band pays a multiple of the person's hourly rate or a set amount an hour.
 *
 * Until an organisation saves its own, the Trinidad and Tobago Minimum Wages
 * Order rules below are used. Client-safe: pure.
 */

export const OVERTIME_SETTING_CODE = "payroll.overtimeRules";

/** When a rule applies. */
export type OvertimeWhen =
  /** Hours over `afterHours` on a normal working day. */
  | "DAY_OVER"
  /** Normal hours over `afterHours` in a week (Monday to Sunday). */
  | "WEEK_OVER"
  /** Every hour on a rest day (by default Sunday). */
  | "REST_DAY"
  /** Every hour on a public holiday. */
  | "PUBLIC_HOLIDAY";

export const OVERTIME_WHEN: readonly OvertimeWhen[] = ["DAY_OVER", "WEEK_OVER", "REST_DAY", "PUBLIC_HOLIDAY"];

export const OVERTIME_WHEN_LABEL: Record<OvertimeWhen, string> = {
  DAY_OVER: "Over a number of hours in a day",
  WEEK_OVER: "Over a number of hours in a week",
  REST_DAY: "On a rest day",
  PUBLIC_HOLIDAY: "On a public holiday",
};

export type OvertimePay =
  /** A multiple of the person's hourly rate, e.g. 1.5. */
  | { kind: "MULTIPLIER"; value: number }
  /** A set amount for each hour, in the pay currency. */
  | { kind: "AMOUNT"; value: number };

export type OvertimeBand = {
  /** How many hours this band covers; null = every hour after the bands before it. */
  hours: number | null;
  pay: OvertimePay;
};

export type OvertimeRule = {
  id: string;
  when: OvertimeWhen;
  /** DAY_OVER / WEEK_OVER: overtime starts after this many hours. Ignored otherwise. */
  afterHours: number | null;
  /** Optional name shown on payslips, e.g. "Night shift". */
  label: string | null;
  bands: OvertimeBand[];
};

export type OvertimeVersion = {
  /** First day it applies, "YYYY-MM-DD". */
  from: string;
  /** Where it comes from (order, agreement), shown beside it. */
  source: string | null;
  /** Rest days, 0 = Sunday … 6 = Saturday. */
  restDays: number[];
  /**
   * Daily-paid and hourly-paid staff are paid a normal day for a public
   * holiday on a working day (Monday to Friday, not a rest day) that they
   * don't work. Absent in older saved rules, which means yes.
   */
  holidayPay: boolean;
  /**
   * Hours already paid as daily overtime also count towards the weekly
   * limit, so a week of long days can earn weekly overtime too. No hour is
   * ever paid as overtime twice. Absent in older saved rules, which means no.
   */
  dailyCountsTowardWeek: boolean;
  /** The day the overtime week starts, 0 = Sunday … 6 = Saturday. Absent in older saved rules, which means Monday. */
  weekStartsOn: number;
  /** Hours are counted in steps of 1 ÷ this: 4 = quarter hours (absent in older saved rules), 2, 10 or 100. */
  unitsPerHour: HoursUnit;
  rules: OvertimeRule[];
};

export const HOURS_UNITS = [4, 2, 10, 100] as const;
export type HoursUnit = (typeof HOURS_UNITS)[number];
export const HOURS_UNIT_LABEL: Record<HoursUnit, string> = {
  4: "Quarter hours (7.25, 7.5, 7.75)",
  2: "Half hours (7.5)",
  10: "Tenths of an hour (7.1, 7.2, every 6 minutes)",
  100: "Hundredths of an hour (7.33, any two decimals)",
};
/** Example hours for a unit, for messages. */
export const HOURS_UNIT_EXAMPLE: Record<HoursUnit, string> = { 4: "7.25 or 7.5", 2: "7 or 7.5", 10: "7.1 or 7.5", 100: "7.33 or 7.5" };

/** Whether hours fit the unit. */
export function fitsHoursUnit(hours: number, unitsPerHour: number): boolean {
  return Math.abs(Math.round(hours * unitsPerHour) - hours * unitsPerHour) < 1e-6;
}

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** T&T Minimum Wages Order: 1.5× / 2× / 3× over 8 a day or 40 a week; 2× / 3× on Sundays and holidays. [confirm with the accountant] */
export const TT_OVERTIME_DEFAULT: readonly OvertimeVersion[] = [
  {
    from: "2015-01-01",
    source: "Minimum Wages Order",
    restDays: [0],
    holidayPay: true,
    dailyCountsTowardWeek: false,
    weekStartsOn: 1,
    unitsPerHour: 4,
    rules: [
      {
        id: "tt-day",
        when: "DAY_OVER",
        afterHours: 8,
        label: null,
        bands: [
          { hours: 4, pay: { kind: "MULTIPLIER", value: 1.5 } },
          { hours: 4, pay: { kind: "MULTIPLIER", value: 2 } },
          { hours: null, pay: { kind: "MULTIPLIER", value: 3 } },
        ],
      },
      {
        id: "tt-week",
        when: "WEEK_OVER",
        afterHours: 40,
        label: null,
        bands: [
          { hours: 4, pay: { kind: "MULTIPLIER", value: 1.5 } },
          { hours: 4, pay: { kind: "MULTIPLIER", value: 2 } },
          { hours: null, pay: { kind: "MULTIPLIER", value: 3 } },
        ],
      },
      {
        id: "tt-rest",
        when: "REST_DAY",
        afterHours: null,
        label: null,
        bands: [
          { hours: 8, pay: { kind: "MULTIPLIER", value: 2 } },
          { hours: null, pay: { kind: "MULTIPLIER", value: 3 } },
        ],
      },
      {
        id: "tt-holiday",
        when: "PUBLIC_HOLIDAY",
        afterHours: null,
        label: null,
        bands: [
          { hours: 8, pay: { kind: "MULTIPLIER", value: 2 } },
          { hours: null, pay: { kind: "MULTIPLIER", value: 3 } },
        ],
      },
    ],
  },
];

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The version in force on a day, or null before the first one. */
export function overtimeVersionOn(versions: readonly OvertimeVersion[], day: string): OvertimeVersion | null {
  return [...versions].filter((version) => version.from <= day).sort((a, b) => a.from.localeCompare(b.from)).at(-1) ?? null;
}

export type OvertimeCheck = { ok: true; version: OvertimeVersion } | { ok: false; message: string };

/**
 * Checks and tidies one version as typed. Every problem is named; nothing
 * is guessed or silently dropped.
 */
export function checkOvertimeVersion(input: unknown): OvertimeCheck {
  if (typeof input !== "object" || input === null) return { ok: false, message: "The overtime rules could not be read." };
  const raw = input as Record<string, unknown>;
  const from = typeof raw.from === "string" ? raw.from.trim() : "";
  if (!ISO_DAY.test(from)) return { ok: false, message: "Enter the date these rules apply from." };
  const source = typeof raw.source === "string" && raw.source.trim() ? raw.source.trim().slice(0, 200) : null;
  const restDays = [...new Set((Array.isArray(raw.restDays) ? raw.restDays : []).map(Number))]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => a - b);
  const unitsPerHour = (HOURS_UNITS as readonly number[]).includes(Number(raw.unitsPerHour)) ? (Number(raw.unitsPerHour) as HoursUnit) : 4;
  const weekStartsOn = raw.weekStartsOn == null || raw.weekStartsOn === "" ? 1 : Number(raw.weekStartsOn);
  if (!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6) return { ok: false, message: "Choose the day the week starts." };
  const toUnit = (value: number) => Math.round(value * unitsPerHour) / unitsPerHour;
  const rawRules = Array.isArray(raw.rules) ? raw.rules : [];
  const rules: OvertimeRule[] = [];
  const seen = new Set<OvertimeWhen>();
  for (const [index, entry] of rawRules.entries()) {
    const name = `Rule ${index + 1}`;
    if (typeof entry !== "object" || entry === null) return { ok: false, message: `${name} could not be read.` };
    const rule = entry as Record<string, unknown>;
    const when = rule.when as OvertimeWhen;
    if (!OVERTIME_WHEN.includes(when)) return { ok: false, message: `${name}: choose when it applies.` };
    if (seen.has(when)) return { ok: false, message: `There are two rules for "${OVERTIME_WHEN_LABEL[when].toLowerCase()}". Keep one.` };
    seen.add(when);
    let afterHours: number | null = null;
    if (when === "DAY_OVER" || when === "WEEK_OVER") {
      const value = Number(rule.afterHours);
      const max = when === "DAY_OVER" ? 24 : 168;
      if (!Number.isFinite(value) || value <= 0 || value > max) {
        return { ok: false, message: `${name}: enter after how many hours overtime starts (more than 0, up to ${max}).` };
      }
      afterHours = toUnit(value);
    }
    if (when === "REST_DAY" && restDays.length === 0) return { ok: false, message: "Choose at least one rest day, or delete the rest-day rule." };
    const rawBands = Array.isArray(rule.bands) ? rule.bands : [];
    if (rawBands.length === 0) return { ok: false, message: `${name}: add at least one band saying what overtime pays.` };
    const bands: OvertimeBand[] = [];
    for (const [bandIndex, bandEntry] of rawBands.entries()) {
      const band = (bandEntry ?? {}) as Record<string, unknown>;
      const last = bandIndex === rawBands.length - 1;
      const hoursRaw = band.hours;
      let hours: number | null = null;
      if (hoursRaw !== null && hoursRaw !== undefined && hoursRaw !== "") {
        const value = Number(hoursRaw);
        if (!Number.isFinite(value) || value <= 0 || value > 168) return { ok: false, message: `${name}, band ${bandIndex + 1}: hours must be more than 0.` };
        hours = toUnit(value);
      }
      if (hours === null && !last) return { ok: false, message: `${name}, band ${bandIndex + 1}: only the last band can cover "every hour after".` };
      const pay = (band.pay ?? {}) as Record<string, unknown>;
      const kind = pay.kind === "AMOUNT" ? "AMOUNT" : pay.kind === "MULTIPLIER" ? "MULTIPLIER" : null;
      const value = Number(pay.value);
      if (!kind) return { ok: false, message: `${name}, band ${bandIndex + 1}: choose a multiple of the rate or an amount an hour.` };
      if (!Number.isFinite(value) || value <= 0 || (kind === "MULTIPLIER" && value > 10)) {
        return {
          ok: false,
          message: kind === "MULTIPLIER" ? `${name}, band ${bandIndex + 1}: the multiple must be more than 0 and at most 10.` : `${name}, band ${bandIndex + 1}: the amount must be more than 0.`,
        };
      }
      bands.push({ hours, pay: { kind, value: Math.round(value * 10000) / 10000 } });
    }
    const id = typeof rule.id === "string" && rule.id.trim() ? rule.id.trim().slice(0, 40) : `rule-${index + 1}`;
    const label = typeof rule.label === "string" && rule.label.trim() ? rule.label.trim().slice(0, 60) : null;
    rules.push({ id, when, afterHours, label, bands });
  }
  rules.sort((a, b) => OVERTIME_WHEN.indexOf(a.when) - OVERTIME_WHEN.indexOf(b.when));
  const holidayPay = raw.holidayPay !== false;
  const dailyCountsTowardWeek = raw.dailyCountsTowardWeek === true;
  return { ok: true, version: { from, source, restDays, holidayPay, dailyCountsTowardWeek, weekStartsOn, unitsPerHour, rules } };
}

/** Cleans a saved list: readable versions only, one per day, oldest first. */
export function normalizeOvertimeVersions(value: unknown): OvertimeVersion[] {
  const byDay = new Map<string, OvertimeVersion>();
  for (const entry of Array.isArray(value) ? value : []) {
    const checked = checkOvertimeVersion(entry);
    if (checked.ok) byDay.set(checked.version.from, checked.version);
  }
  return [...byDay.values()].sort((a, b) => a.from.localeCompare(b.from));
}

function hoursText(hours: number): string {
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

export function payText(pay: OvertimePay, formatAmount: (value: number) => string = (value) => value.toFixed(2)): string {
  return pay.kind === "MULTIPLIER" ? `${pay.value}× the hourly rate` : `${formatAmount(pay.value)} an hour`;
}

/** "Over 8 hours in a working day" etc. */
export function ruleWhenText(rule: OvertimeRule, restDays: readonly number[]): string {
  const name = rule.label ? `${rule.label}: ` : "";
  if (rule.when === "DAY_OVER") return `${name}Over ${hoursText(rule.afterHours ?? 0)} on a working day`;
  if (rule.when === "WEEK_OVER") return `${name}Over ${hoursText(rule.afterHours ?? 0)} in a week`;
  if (rule.when === "REST_DAY") {
    const days = restDays.map((day) => WEEKDAY_NAMES[day]).join(" and ");
    return `${name}On a rest day (${days || "none chosen"})`;
  }
  return `${name}On a public holiday`;
}

/** "the first 4 hours at 1.5× the hourly rate, the next 4 hours at 2×…, after that 3×…" */
export function bandsText(bands: readonly OvertimeBand[], formatAmount?: (value: number) => string): string {
  return bands
    .map((band, index) => {
      const pay = payText(band.pay, formatAmount);
      if (band.hours === null) return index === 0 ? `every hour at ${pay}` : `after that ${pay}`;
      return `${index === 0 ? "the first" : "the next"} ${hoursText(band.hours)} at ${pay}`;
    })
    .join(", ");
}
