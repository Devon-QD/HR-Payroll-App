/**
 * Severance pay on retrenchment (Pay engine). The Retrenchment and Severance
 * Benefits Act, Chap. 88:13, s.18: after more than a year's unbroken
 * service, two weeks' basic pay a year (half a month for monthly-paid
 * staff) for years 1 to 4, and three weeks (three-quarters of a month) for
 * the 5th year and each year after, part years pro rata. These are Pay
 * rules defaults the owner can change by date.
 * Client-safe: pure.
 */

export type SeveranceBand = {
  /** The first year of service (1, 5, …) this rate applies to. */
  fromYear: number;
  /** Weeks of basic pay for each year, for weekly, daily and hourly pay. */
  weeks: number;
  /** Share of a month's basic pay for each year, for monthly pay. */
  monthShare: number;
};

export type SeveranceRule = {
  /** Unbroken service needed, in months (the Act: more than one year). */
  minimumMonths: number;
  bands: SeveranceBand[];
  /** A part year counts pro rata (the Act), or only whole years. */
  partYears: "PRO_RATA" | "WHOLE_YEARS";
  /** At most this many weeks of basic pay; null: no cap. */
  capWeeks: number | null;
  /** Taxed like pay (PAYE, NIS, Health Surcharge), or not. */
  taxed: boolean;
};

export const DEFAULT_SEVERANCE: SeveranceRule = {
  minimumMonths: 12,
  bands: [
    { fromYear: 1, weeks: 2, monthShare: 0.5 },
    { fromYear: 5, weeks: 3, monthShare: 0.75 },
  ],
  partYears: "PRO_RATA",
  capWeeks: null,
  taxed: true,
};

export const SEVERANCE_LABEL = "Severance pay";

const num = (value: unknown) => (value == null || value === "" ? Number.NaN : Number(value));
const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;

/** Checks the rule from a form or a saved value. A missing value is the Act's default. */
export function checkSeveranceRule(value: unknown): { ok: true; rule: SeveranceRule } | { ok: false; message: string } {
  if (value == null) return { ok: true, rule: structuredClone(DEFAULT_SEVERANCE) };
  if (typeof value !== "object") return { ok: false, message: "Fill in the severance rules." };
  const raw = value as Record<string, unknown>;
  const minimumMonths = raw.minimumMonths == null || raw.minimumMonths === "" ? DEFAULT_SEVERANCE.minimumMonths : num(raw.minimumMonths);
  if (!Number.isInteger(minimumMonths) || minimumMonths < 0 || minimumMonths > 120) {
    return { ok: false, message: "Service needed for severance must be a whole number of months from 0 to 120." };
  }
  const bands: SeveranceBand[] = [];
  for (const entry of Array.isArray(raw.bands) ? raw.bands.slice(0, 4) : []) {
    const row = (entry ?? {}) as Record<string, unknown>;
    if ([row.fromYear, row.weeks, row.monthShare].every((part) => part == null || part === "")) continue;
    const fromYear = num(row.fromYear);
    const weeks = num(row.weeks);
    const monthShare = num(row.monthShare);
    if (!Number.isInteger(fromYear) || fromYear < 1 || fromYear > 60) return { ok: false, message: "Each severance rate needs the year it starts from (1 to 60)." };
    if (!Number.isFinite(weeks) || weeks < 0 || weeks > 52) return { ok: false, message: "Weeks a year must be from 0 to 52." };
    if (!Number.isFinite(monthShare) || monthShare < 0 || monthShare > 12) return { ok: false, message: "Months a year must be from 0 to 12." };
    bands.push({ fromYear, weeks: round(weeks), monthShare: round(monthShare, 4) });
  }
  if (bands.length === 0) return { ok: false, message: "Add at least one severance rate." };
  bands.sort((a, b) => a.fromYear - b.fromYear);
  if (bands[0]!.fromYear !== 1) return { ok: false, message: "The first severance rate must start from year 1." };
  if (new Set(bands.map((band) => band.fromYear)).size !== bands.length) return { ok: false, message: "Two severance rates start from the same year." };
  const partYears = raw.partYears === "WHOLE_YEARS" ? "WHOLE_YEARS" : "PRO_RATA";
  const capWeeks = raw.capWeeks == null || raw.capWeeks === "" ? null : num(raw.capWeeks);
  if (capWeeks != null && (!Number.isFinite(capWeeks) || capWeeks <= 0 || capWeeks > 520)) {
    return { ok: false, message: "The severance cap must be from 1 to 520 weeks, or blank for none." };
  }
  return { ok: true, rule: { minimumMonths, bands, partYears, capWeeks: capWeeks == null ? null : round(capWeeks), taxed: raw.taxed !== false } };
}

const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];

/** Whole months from start to the day after `lastDay`, plus the share of a part month. */
function serviceMonths(start: string, lastDay: string): number {
  const [sy, sm, sd] = parts(start);
  const [ly, lm, ld] = parts(lastDay);
  const end = new Date(Date.UTC(ly, lm - 1, ld) + 86_400_000);
  const [ey, em, ed] = [end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate()];
  let months = (ey - sy) * 12 + (em - sm);
  if (ed < sd) months -= 1;
  const anchor = Date.UTC(sy, sm - 1 + months, sd);
  const next = Date.UTC(sy, sm + months, sd);
  return months + Math.max(0, end.getTime() - anchor) / (next - anchor);
}

export type SeveranceResult = {
  /** Years of service counted (part years as a share). */
  years: number;
  amount: number;
  detail: string;
  /** Why there is none, when amount is 0. */
  reason: string | null;
};

/**
 * Severance for unbroken service from `serviceStart` to `lastDay`.
 * `monthly` is the basic monthly pay for monthly-paid staff; `weekly` the
 * basic weekly pay for weekly, daily and hourly pay.
 */
export function severancePay(input: {
  rule: SeveranceRule;
  serviceStart: string;
  lastDay: string;
  pay: { kind: "MONTHLY"; monthly: number } | { kind: "WEEKLY"; weekly: number };
}): SeveranceResult {
  const months = serviceMonths(input.serviceStart, input.lastDay);
  const fullYears = months / 12;
  if (months < input.rule.minimumMonths || months <= 0) {
    return { years: round(fullYears), amount: 0, detail: "", reason: `Under ${input.rule.minimumMonths} months' service.` };
  }
  const years = input.rule.partYears === "WHOLE_YEARS" ? Math.floor(fullYears + 1e-9) : fullYears;
  const unitFor = (band: SeveranceBand) => (input.pay.kind === "MONTHLY" ? band.monthShare * input.pay.monthly : band.weeks * input.pay.weekly);
  let amount = 0;
  const pieces: string[] = [];
  const bands = input.rule.bands;
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index]!;
    const from = band.fromYear - 1;
    const to = index + 1 < bands.length ? bands[index + 1]!.fromYear - 1 : Number.POSITIVE_INFINITY;
    const share = Math.max(0, Math.min(years, to) - from);
    if (share <= 0) continue;
    amount += share * unitFor(band);
    const per = input.pay.kind === "MONTHLY" ? `${band.monthShare} of a month` : `${band.weeks} weeks`;
    pieces.push(`${round(share)} year${round(share) === 1 ? "" : "s"} × ${per}`);
  }
  let capped = false;
  if (input.rule.capWeeks != null) {
    const weekly = input.pay.kind === "MONTHLY" ? (input.pay.monthly * 12) / 52 : input.pay.weekly;
    const cap = input.rule.capWeeks * weekly;
    if (amount > cap) {
      amount = cap;
      capped = true;
    }
  }
  const basis = input.pay.kind === "MONTHLY" ? `${input.pay.monthly.toFixed(2)} a month` : `${input.pay.weekly.toFixed(2)} a week`;
  return {
    years: round(years),
    amount: round(amount),
    detail: `${pieces.join(" + ")} at ${basis} basic pay${capped ? `, capped at ${input.rule.capWeeks} weeks` : ""}`,
    reason: null,
  };
}
