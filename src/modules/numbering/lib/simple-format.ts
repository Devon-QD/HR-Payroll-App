import {
  FY_FORMATS,
  NUMBERING_SCOPES,
  SCOPE_TOKEN,
  type FyFormat,
  type NumberingScope,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";

/**
 * The plain-language number format used on the reference type form: a few
 * choices instead of tokens. It always turns into an ordinary SchemeConfig,
 * so the engine, its checks and its safeguards are unchanged.
 *
 *   Starts with  BN      Year  calendar     Digits 3   Separator /
 *   → {PREFIX}/{YYYY}/{SEQ}, restarts each year → BN/2026/001
 */
export const YEAR_STYLES = ["CALENDAR", "FINANCIAL", "NONE"] as const;
export type YearStyle = (typeof YEAR_STYLES)[number];

export const SEPARATORS = ["/", "-", "."] as const;
export type Separator = (typeof SEPARATORS)[number];

export type SimpleFormat = {
  /** The letters at the start, e.g. BN. */
  startsWith: string;
  year: YearStyle;
  /** Minimum digits of the running number (3 → 001). */
  digits: number;
  separator: Separator;
  /**
   * Who keeps their own run of numbers: the whole organisation, or each
   * department / location / branch / project, with its code in the reference.
   */
  splitBy: NumberingScope;
  fyStartMonth: number;
  fyFormat: FyFormat;
  /** A pattern typed by hand (Advanced). Null: built from the choices. */
  custom: string | null;
};

export const YEAR_STYLE_LABELS: Record<YearStyle, { label: string; hint: string }> = {
  CALENDAR: { label: "Calendar year", hint: "Starts again at 001 every 1 January" },
  FINANCIAL: { label: "Financial year", hint: "Starts again at 001 when the financial year begins" },
  NONE: { label: "No year", hint: "Keeps counting up and never starts again" },
};

export const SPLIT_BY_LABELS: Record<NumberingScope, { label: string; example: string }> = {
  ORGANISATION: { label: "One run of numbers for everyone", example: "BN/2026/001" },
  DEPARTMENT: { label: "Each department numbers separately", example: "BN/HR/2026/001 and BN/FIN/2026/001" },
  LOCATION: { label: "Each location numbers separately", example: "BN/HQ/2026/001" },
  BRANCH: { label: "Each branch numbers separately", example: "BN/MAIN/2026/001" },
  PROJECT: { label: "Each project numbers separately", example: "BN/PRJ01/2026/001" },
};

export function coerceSplitBy(value: unknown): NumberingScope {
  return (NUMBERING_SCOPES as readonly unknown[]).includes(value) ? (value as NumberingScope) : "ORGANISATION";
}

export const FY_FORMAT_EXAMPLES: Record<FyFormat, string> = {
  "YYYY/YYYY": "2026/2027",
  "YYYY-YYYY": "2026-2027",
  FYYYYY: "FY2027",
  "YY/YY": "26/27",
};

export function defaultSimpleFormat(code = ""): SimpleFormat {
  return {
    startsWith: code,
    year: "CALENDAR",
    digits: 3,
    separator: "/",
    splitBy: "ORGANISATION",
    fyStartMonth: 10,
    fyFormat: "YYYY-YYYY",
    custom: null,
  };
}

/** The pattern the choices stand for. */
export function builtPattern(format: Pick<SimpleFormat, "year" | "separator" | "splitBy">): string {
  const parts = ["{PREFIX}"];
  const token = SCOPE_TOKEN[format.splitBy];
  if (token) parts.push(`{${token}}`);
  if (format.year === "CALENDAR") parts.push("{YYYY}");
  if (format.year === "FINANCIAL") parts.push("{FY}");
  parts.push("{SEQ}");
  return parts.join(format.separator);
}

export function simpleFormatToConfig(format: SimpleFormat): SchemeConfig {
  return {
    pattern: format.custom?.trim() || builtPattern(format),
    prefix: format.startsWith.trim().toUpperCase() || null,
    orgCode: null,
    suffix: null,
    padding: format.digits,
    resetPolicy: format.year === "CALENDAR" ? "CALENDAR_YEAR" : format.year === "FINANCIAL" ? "FINANCIAL_YEAR" : "CONTINUOUS",
    fyStartMonth: format.year === "FINANCIAL" ? format.fyStartMonth : 1,
    fyStartDay: 1,
    fyFormat: format.fyFormat,
    scope: format.splitBy,
    startValue: 1,
  };
}

/**
 * Reads a published format back into the simple choices. `simple: false`
 * means it uses something the simple form cannot show (monthly restarts, a
 * suffix, an organisation code, a different starting number, a financial
 * year that does not start on the 1st); it is then changed only on the
 * numbering page.
 */
export function simpleFormatFromConfig(config: SchemeConfig): { format: SimpleFormat; simple: boolean } {
  const year: YearStyle =
    config.resetPolicy === "CALENDAR_YEAR" ? "CALENDAR" : config.resetPolicy === "FINANCIAL_YEAR" ? "FINANCIAL" : "NONE";
  const splitBy = coerceSplitBy(config.scope);
  const base = {
    startsWith: config.prefix ?? "",
    year,
    digits: config.padding,
    splitBy,
    fyStartMonth: config.fyStartMonth,
    fyFormat: (FY_FORMATS as readonly string[]).includes(config.fyFormat) ? config.fyFormat : "YYYY-YYYY",
  };
  const simple =
    config.resetPolicy !== "MONTHLY" &&
    !config.orgCode &&
    !config.suffix &&
    config.startValue === 1 &&
    (config.resetPolicy !== "FINANCIAL_YEAR" || config.fyStartDay === 1);
  const separator = SEPARATORS.find((candidate) => builtPattern({ year, separator: candidate, splitBy }) === config.pattern);
  return {
    format: { ...base, separator: separator ?? "/", custom: separator ? null : config.pattern },
    simple,
  };
}

/** One line for lists: "Restarts every year · each department numbers separately". */
export function describeFormat(format: SimpleFormat): string {
  const restart =
    format.year === "CALENDAR"
      ? "Restarts every year"
      : format.year === "FINANCIAL"
        ? "Restarts every financial year"
        : "Never restarts";
  return format.splitBy === "ORGANISATION" ? restart : `${restart} · ${SPLIT_BY_LABELS[format.splitBy].label.toLowerCase()}`;
}
