/**
 * How certain an asset's historical information is (enterprise phase A).
 *
 * Organisations moving from paper or spreadsheet registers often do not know
 * when an asset was bought, what it cost or when someone received it. These
 * helpers keep "unknown", "approximate" and "not recorded" apart, so nothing
 * is invented: an unknown date is never replaced by the day the record was
 * made, and an unknown cost is never counted as zero.
 *
 * Client-safe (no Prisma import). The database checks the same value lists.
 */

export const DATE_PRECISIONS = ["EXACT", "MONTH", "YEAR", "ESTIMATED", "UNKNOWN", "NOT_APPLICABLE"] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

export const DATE_PRECISION_LABELS: Record<DatePrecision, string> = {
  EXACT: "Exact date",
  MONTH: "Month and year",
  YEAR: "Year only",
  ESTIMATED: "Estimated date",
  UNKNOWN: "Unknown",
  NOT_APPLICABLE: "Not applicable",
};

export const COST_CERTAINTIES = ["KNOWN", "ESTIMATED", "UNKNOWN", "CONFIRMED_ZERO", "NOT_APPLICABLE"] as const;
export type CostCertainty = (typeof COST_CERTAINTIES)[number];

export const COST_CERTAINTY_LABELS: Record<CostCertainty, string> = {
  KNOWN: "Known",
  ESTIMATED: "Estimated",
  UNKNOWN: "Unknown",
  CONFIRMED_ZERO: "No cost (confirmed)",
  NOT_APPLICABLE: "Not applicable",
};

export const WHEREABOUTS = [
  "AT_HOME_LOCATION",
  "WITH_CUSTODIAN",
  "AUTHORISED_OFF_SITE",
  "TEMPORARILY_TRANSFERRED",
  "IN_TRANSIT",
  "EXTERNAL_REPAIR",
  "IN_STORAGE",
  "NOT_VERIFIED",
] as const;
export type Whereabouts = (typeof WHEREABOUTS)[number];

export const WHEREABOUTS_LABELS: Record<Whereabouts, string> = {
  AT_HOME_LOCATION: "At its home location",
  WITH_CUSTODIAN: "With its custodian",
  AUTHORISED_OFF_SITE: "Authorised off-site",
  TEMPORARILY_TRANSFERRED: "Temporarily transferred",
  IN_TRANSIT: "In transit",
  EXTERNAL_REPAIR: "Under external repair",
  IN_STORAGE: "In storage",
  NOT_VERIFIED: "Whereabouts not verified",
};

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

export const isDatePrecision = (value: unknown): value is DatePrecision => isOneOf(DATE_PRECISIONS, value);
export const isCostCertainty = (value: unknown): value is CostCertainty => isOneOf(COST_CERTAINTIES, value);
export const isWhereabouts = (value: unknown): value is Whereabouts => isOneOf(WHEREABOUTS, value);

/**
 * The precision that applies to a stored date. A date entered before phase A
 * (no precision stored) reads as an exact recorded date; no date and no
 * precision is "not recorded" (null).
 */
export function effectiveDatePrecision(date: string | null | undefined, precision: string | null | undefined): DatePrecision | null {
  if (isDatePrecision(precision)) return precision;
  return date ? "EXACT" : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayMonthYear(iso: string): { day: number; month: number; year: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/**
 * A historical date in words, never more precise than what was recorded:
 * "6 Dec 2026", "Dec 2026", "2026", "About 6 Dec 2026", "Unknown",
 * "Not applicable" or "Not recorded".
 */
export function formatHistoricalDate(date: string | null | undefined, precision: string | null | undefined): string {
  const effective = effectiveDatePrecision(date, precision);
  if (effective === null) return "Not recorded";
  if (effective === "UNKNOWN") return "Unknown";
  if (effective === "NOT_APPLICABLE") return "Not applicable";
  const parts = date ? dayMonthYear(date) : null;
  if (!parts) return "Not recorded";
  const month = MONTHS[parts.month - 1];
  if (effective === "YEAR") return String(parts.year);
  if (effective === "MONTH") return `${month} ${parts.year}`;
  const exact = `${parts.day} ${month} ${parts.year}`;
  return effective === "ESTIMATED" ? `About ${exact}` : exact;
}

export type HistoricalDateInput = { date: string | null; precision: DatePrecision | null };
export type HistoricalDateResult = { ok: true; value: HistoricalDateInput } | { ok: false; message: string };

/**
 * Checks and normalises a date with its precision before saving. Month-only
 * dates are stored as the 1st of the month and year-only dates as 1 January;
 * the precision says how much of that is real. Unknown and not applicable
 * carry no date.
 */
export function normalizeHistoricalDate(
  label: string,
  date: string | null | undefined,
  precision: string | null | undefined,
): HistoricalDateResult {
  const cleanDate = date?.trim() || null;
  const chosen = precision?.trim() || null;
  if (chosen !== null && !isDatePrecision(chosen)) return { ok: false, message: `${label}: choose how certain the date is.` };
  if (chosen === "UNKNOWN" || chosen === "NOT_APPLICABLE") return { ok: true, value: { date: null, precision: chosen } };
  if (!cleanDate) {
    if (chosen) return { ok: false, message: `${label}: enter the date, or choose Unknown.` };
    return { ok: true, value: { date: null, precision: null } };
  }
  const parts = dayMonthYear(cleanDate) ?? (/^\d{4}-\d{2}$/.test(cleanDate) ? dayMonthYear(`${cleanDate}-01`) : null) ?? (/^\d{4}$/.test(cleanDate) ? dayMonthYear(`${cleanDate}-01-01`) : null);
  if (!parts || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) {
    return { ok: false, message: `${label}: that is not a valid date.` };
  }
  const effective: DatePrecision = (chosen as DatePrecision | null) ?? "EXACT";
  const pad = (n: number) => String(n).padStart(2, "0");
  const stored =
    effective === "YEAR"
      ? `${parts.year}-01-01`
      : effective === "MONTH"
        ? `${parts.year}-${pad(parts.month)}-01`
        : `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
  return { ok: true, value: { date: stored, precision: effective } };
}

/** The certainty that applies to a stored cost (a cost entered before phase A reads as known). */
export function effectiveCostCertainty(cost: string | number | null | undefined, certainty: string | null | undefined): CostCertainty | null {
  if (isCostCertainty(certainty)) return certainty;
  return cost === null || cost === undefined || cost === "" ? null : "KNOWN";
}

export type CostInputResult =
  | { ok: true; value: { cost: string | null; certainty: CostCertainty | null } }
  | { ok: false; message: string };

/** Checks a cost with its certainty before saving. Unknown carries no figure; confirmed zero stores 0. */
export function normalizeCost(cost: string | null | undefined, certainty: string | null | undefined): CostInputResult {
  const figure = cost?.trim().replace(/,/g, "") || null;
  const chosen = certainty?.trim() || null;
  if (chosen !== null && !isCostCertainty(chosen)) return { ok: false, message: "Purchase cost: choose how certain the cost is." };
  if (chosen === "UNKNOWN" || chosen === "NOT_APPLICABLE") return { ok: true, value: { cost: null, certainty: chosen } };
  if (chosen === "CONFIRMED_ZERO") return { ok: true, value: { cost: "0", certainty: chosen } };
  if (figure === null) {
    if (chosen) return { ok: false, message: "Purchase cost: enter the amount, or choose Unknown." };
    return { ok: true, value: { cost: null, certainty: null } };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(figure)) return { ok: false, message: "Purchase cost: enter an amount such as 1250.00." };
  if (Number(figure) === 0 && chosen !== "ESTIMATED") {
    return { ok: false, message: "Purchase cost: for no cost, choose No cost (confirmed); otherwise choose Unknown." };
  }
  return { ok: true, value: { cost: figure, certainty: (chosen as CostCertainty | null) ?? "KNOWN" } };
}

/**
 * Sums costs for a report without hiding gaps: unknown or unrecorded costs
 * are counted, not added as zero, and estimates are totalled separately.
 */
export function summarizeCosts(rows: Array<{ cost: string | number | null; certainty: string | null }>): {
  known: number;
  estimated: number;
  unknownCount: number;
  notRecordedCount: number;
} {
  const totals = { known: 0, estimated: 0, unknownCount: 0, notRecordedCount: 0 };
  for (const row of rows) {
    const certainty = effectiveCostCertainty(row.cost, row.certainty);
    const amount = row.cost === null || row.cost === "" ? null : Number(row.cost);
    if (certainty === null) totals.notRecordedCount += 1;
    else if (certainty === "UNKNOWN") totals.unknownCount += 1;
    else if (certainty === "ESTIMATED" && amount !== null) totals.estimated += amount;
    else if ((certainty === "KNOWN" || certainty === "CONFIRMED_ZERO") && amount !== null) totals.known += amount;
  }
  totals.known = Math.round(totals.known * 100) / 100;
  totals.estimated = Math.round(totals.estimated * 100) / 100;
  return totals;
}

const PLACEHOLDER_IDENTIFIERS = new Set([
  "NA",
  "NONE",
  "NIL",
  "NULL",
  "UNKNOWN",
  "NOTRECORDED",
  "NOTFOUND",
  "NOTAPPLICABLE",
  "TBD",
  "TBA",
  "PENDING",
  "NOSERIAL",
  "NOTAG",
  "NOSN",
]);

/**
 * The normalised form used to spot duplicate serial numbers and tags:
 * letters and digits, upper case. Placeholders mean "no identifier" (null)
 * and never collide. Mirrors assets.asset_identifier_key() in the database.
 */
export function identifierKey(value: string | null | undefined): string | null {
  const key = (value ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return key === "" || PLACEHOLDER_IDENTIFIERS.has(key) ? null : key;
}
