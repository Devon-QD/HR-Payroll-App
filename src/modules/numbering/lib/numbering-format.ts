/**
 * Universal numbering engine: the pure part (no database).
 *
 * A numbering scheme is a pattern of controlled tokens and literal text,
 * e.g. `{ORG}/{PREFIX}/{YYYY}/{SEQ}`. Administrators never supply code: the
 * pattern is parsed against a fixed token list, literal text is limited to
 * letters, digits and a few separators, and every scheme is validated so a
 * reset policy cannot produce the same reference twice (a yearly reset with
 * no year in the pattern, a department counter with no department code…).
 *
 * Periods are worked out in the organisation's time zone from local
 * calendar parts, so the same instant gives the same period on every server.
 */

export const NUMBERING_TOKENS = [
  "ORG",
  "PREFIX",
  "TYPE",
  "DEPT",
  "DIV",
  "LOC",
  "BRANCH",
  "PROJECT",
  "YYYY",
  "YY",
  "FY",
  "MM",
  "DD",
  "SEQ",
  "SUFFIX",
] as const;

export type NumberingToken = (typeof NUMBERING_TOKENS)[number];

export const TOKEN_LABELS: Record<NumberingToken, string> = {
  ORG: "Organisation code",
  PREFIX: "Document prefix",
  TYPE: "Reference type code",
  DEPT: "Department code",
  DIV: "Division code",
  LOC: "Location code",
  BRANCH: "Branch / business unit code",
  PROJECT: "Project code",
  YYYY: "Calendar year (2026)",
  YY: "Two-digit year (26)",
  FY: "Financial year",
  MM: "Month (01–12)",
  DD: "Day (01–31)",
  SEQ: "Sequence number",
  SUFFIX: "Suffix",
};

export const RESET_POLICIES = [
  "CONTINUOUS",
  "CALENDAR_YEAR",
  "FINANCIAL_YEAR",
  "MONTHLY",
] as const;
export type ResetPolicy = (typeof RESET_POLICIES)[number];

export const RESET_POLICY_LABELS: Record<ResetPolicy, string> = {
  CONTINUOUS: "Continuous (never resets)",
  CALENDAR_YEAR: "Restart each calendar year",
  FINANCIAL_YEAR: "Restart each financial year",
  MONTHLY: "Restart each month",
};

export const FY_FORMATS = ["YYYY/YYYY", "YYYY-YYYY", "FYYYYY", "YY/YY"] as const;
export type FyFormat = (typeof FY_FORMATS)[number];

export const NUMBERING_SCOPES = ["ORGANISATION", "DEPARTMENT", "LOCATION", "BRANCH", "PROJECT"] as const;
export type NumberingScope = (typeof NUMBERING_SCOPES)[number];

export const SCOPE_LABELS: Record<NumberingScope, string> = {
  ORGANISATION: "One counter for the organisation",
  DEPARTMENT: "A separate counter for each department",
  LOCATION: "A separate counter for each location",
  BRANCH: "A separate counter for each branch / business unit",
  PROJECT: "A separate counter for each project",
};

/** The token a scoped counter needs so two scopes never render the same text. */
export const SCOPE_TOKEN: Record<NumberingScope, NumberingToken | null> = {
  ORGANISATION: null,
  DEPARTMENT: "DEPT",
  LOCATION: "LOC",
  BRANCH: "BRANCH",
  PROJECT: "PROJECT",
};

export const MAX_PADDING = 12;
const LITERAL_PATTERN = /^[A-Za-z0-9 /\-._()]*$/;
const VALUE_PATTERN = /^[A-Za-z0-9/\-._()]*$/;
const MAX_CODE_LENGTH = 20;
const MAX_PATTERN_LENGTH = 80;

export type PatternPart =
  | { kind: "text"; value: string }
  | { kind: "token"; token: NumberingToken };

export type ParsedPattern =
  | { ok: true; parts: PatternPart[]; tokens: Set<NumberingToken> }
  | { ok: false; error: string };

/** Splits a pattern into literal text and known tokens. Unknown → error. */
export function parsePattern(pattern: string): ParsedPattern {
  if (pattern.length === 0) return { ok: false, error: "Enter a numbering pattern." };
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return { ok: false, error: `The pattern can be at most ${MAX_PATTERN_LENGTH} characters.` };
  }
  const parts: PatternPart[] = [];
  const tokens = new Set<NumberingToken>();
  let index = 0;
  while (index < pattern.length) {
    const open = pattern.indexOf("{", index);
    const closeBeforeOpen = pattern.indexOf("}", index);
    if (closeBeforeOpen !== -1 && (open === -1 || closeBeforeOpen < open)) {
      return { ok: false, error: "The pattern has a } without a matching {." };
    }
    if (open === -1) {
      parts.push({ kind: "text", value: pattern.slice(index) });
      break;
    }
    if (open > index) parts.push({ kind: "text", value: pattern.slice(index, open) });
    const close = pattern.indexOf("}", open);
    if (close === -1) return { ok: false, error: "The pattern has a { without a closing }." };
    const name = pattern.slice(open + 1, close).trim().toUpperCase();
    if (!(NUMBERING_TOKENS as readonly string[]).includes(name)) {
      return { ok: false, error: `{${pattern.slice(open + 1, close)}} is not a recognised component.` };
    }
    const token = name as NumberingToken;
    if (tokens.has(token)) {
      return { ok: false, error: `{${token}} appears more than once.` };
    }
    tokens.add(token);
    parts.push({ kind: "token", token });
    index = close + 1;
  }
  for (const part of parts) {
    if (part.kind === "text" && !LITERAL_PATTERN.test(part.value)) {
      return {
        ok: false,
        error: "Fixed text may contain only letters, digits, spaces and / - . _ ( ).",
      };
    }
  }
  return { ok: true, parts, tokens };
}

export type SchemeConfig = {
  pattern: string;
  prefix?: string | null;
  orgCode?: string | null;
  suffix?: string | null;
  padding: number;
  resetPolicy: ResetPolicy;
  fyStartMonth: number;
  fyStartDay: number;
  fyFormat: FyFormat;
  scope: NumberingScope;
  startValue: number;
};

export type SchemeValidation = { errors: string[]; warnings: string[] };

function fyIsCalendarYear(config: Pick<SchemeConfig, "fyStartMonth" | "fyStartDay">): boolean {
  return config.fyStartMonth === 1 && config.fyStartDay === 1;
}

/**
 * Checks a scheme before it can be saved or published. Errors block
 * activation; warnings are shown but allowed.
 */
export function validateScheme(config: SchemeConfig): SchemeValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = parsePattern(config.pattern.trim());
  if (!parsed.ok) return { errors: [parsed.error], warnings };
  const { tokens } = parsed;

  if (!tokens.has("SEQ")) errors.push("The pattern must include {SEQ}, the sequence number.");

  const checkValue = (label: string, token: NumberingToken, value: string | null | undefined) => {
    const trimmed = value?.trim() ?? "";
    if (tokens.has(token) && trimmed.length === 0) {
      errors.push(`The pattern uses {${token}}, so enter the ${label.toLowerCase()}.`);
    }
    if (trimmed.length > MAX_CODE_LENGTH) {
      errors.push(`The ${label.toLowerCase()} can be at most ${MAX_CODE_LENGTH} characters.`);
    }
    if (trimmed.length > 0 && !VALUE_PATTERN.test(trimmed)) {
      errors.push(`The ${label.toLowerCase()} may contain only letters, digits and / - . _ ( ).`);
    }
    if (trimmed.length > 0 && !tokens.has(token)) {
      warnings.push(`The ${label.toLowerCase()} is set but the pattern does not use {${token}}.`);
    }
  };
  checkValue("Prefix", "PREFIX", config.prefix);
  checkValue("Organisation code", "ORG", config.orgCode);
  checkValue("Suffix", "SUFFIX", config.suffix);

  if (!Number.isInteger(config.padding) || config.padding < 1 || config.padding > MAX_PADDING) {
    errors.push(`Minimum digits must be between 1 and ${MAX_PADDING}.`);
  }
  if (!Number.isInteger(config.startValue) || config.startValue < 1) {
    errors.push("The starting number must be a whole number of at least 1.");
  }
  if (
    !Number.isInteger(config.fyStartMonth) ||
    config.fyStartMonth < 1 ||
    config.fyStartMonth > 12 ||
    !Number.isInteger(config.fyStartDay) ||
    config.fyStartDay < 1 ||
    config.fyStartDay > 28
  ) {
    errors.push("The financial year must start on a day between 1 and 28 of a month.");
  }

  const hasYear = tokens.has("YYYY") || tokens.has("YY");
  switch (config.resetPolicy) {
    case "CALENDAR_YEAR":
      if (!hasYear) {
        errors.push(
          "Numbering restarts each calendar year, so the pattern needs {YYYY} or {YY}; otherwise every year would repeat the same references.",
        );
      }
      break;
    case "FINANCIAL_YEAR":
      if (!tokens.has("FY") && !(fyIsCalendarYear(config) && hasYear)) {
        errors.push(
          "Numbering restarts each financial year, so the pattern needs {FY}; otherwise every financial year would repeat the same references.",
        );
      }
      break;
    case "MONTHLY":
      if (!tokens.has("MM") || !(hasYear || tokens.has("FY"))) {
        errors.push(
          "Numbering restarts each month, so the pattern needs {MM} and a year ({YYYY}, {YY} or {FY}).",
        );
      }
      break;
    case "CONTINUOUS":
      break;
    default:
      errors.push("Choose a reset policy.");
  }
  if (tokens.has("YY") && !tokens.has("YYYY") && config.resetPolicy !== "CONTINUOUS") {
    warnings.push("{YY} repeats every hundred years; {YYYY} is unambiguous.");
  }

  if (config.scope === "DEPARTMENT" && !tokens.has("DEPT")) {
    errors.push(
      "Each department has its own counter, so the pattern needs {DEPT}; otherwise two departments would issue the same reference.",
    );
  }
  if (config.scope === "LOCATION" && !tokens.has("LOC")) {
    errors.push(
      "Each location has its own counter, so the pattern needs {LOC}; otherwise two locations would issue the same reference.",
    );
  }
  if (config.scope === "PROJECT" && !tokens.has("PROJECT")) {
    errors.push(
      "Each project has its own counter, so the pattern needs {PROJECT}; otherwise two projects would issue the same reference.",
    );
  }
  if (config.scope === "BRANCH" && !tokens.has("BRANCH")) {
    errors.push(
      "Each branch has its own counter, so the pattern needs {BRANCH}; otherwise two branches would issue the same reference.",
    );
  }
  if (tokens.has("DD") && !tokens.has("MM")) {
    warnings.push("{DD} without {MM} is hard to read; consider adding the month.");
  }

  return { errors, warnings };
}

// ---------------------------------------------------------------------------
// Periods (organisation time zone)
// ---------------------------------------------------------------------------

export type LocalDate = { year: number; month: number; day: number };

/** Calendar date of `instant` in `timeZone` (e.g. America/Port_of_Spain). */
export function localDateIn(instant: Date, timeZone: string): LocalDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

type FyConfig = Pick<SchemeConfig, "fyStartMonth" | "fyStartDay">;

/** Calendar year in which the financial year containing `date` began. */
export function financialYearStart(date: LocalDate, config: FyConfig): number {
  const onOrAfterStart =
    date.month > config.fyStartMonth ||
    (date.month === config.fyStartMonth && date.day >= config.fyStartDay);
  return onOrAfterStart ? date.year : date.year - 1;
}

export function financialYearLabel(
  startYear: number,
  config: FyConfig & { fyFormat: FyFormat },
): string {
  const endYear = fyIsCalendarYear(config) ? startYear : startYear + 1;
  const two = (year: number) => String(year % 100).padStart(2, "0");
  switch (config.fyFormat) {
    case "YYYY-YYYY":
      return startYear === endYear ? `${startYear}` : `${startYear}-${endYear}`;
    case "FYYYYY":
      return `FY${endYear}`;
    case "YY/YY":
      return startYear === endYear ? two(startYear) : `${two(startYear)}/${two(endYear)}`;
    case "YYYY/YYYY":
    default:
      return startYear === endYear ? `${startYear}` : `${startYear}/${endYear}`;
  }
}

/**
 * Counter key for the numbering period containing `date`. The financial-year
 * key carries its start day so moving the financial year opens a new counter
 * rather than silently continuing a different period.
 */
export function periodKeyFor(
  date: LocalDate,
  config: Pick<SchemeConfig, "resetPolicy" | "fyStartMonth" | "fyStartDay">,
): string {
  switch (config.resetPolicy) {
    case "CALENDAR_YEAR":
      return `Y${date.year}`;
    case "MONTHLY":
      return `M${date.year}-${String(date.month).padStart(2, "0")}`;
    case "FINANCIAL_YEAR":
      return `FY${financialYearStart(date, config)}-${String(config.fyStartMonth).padStart(2, "0")}${String(config.fyStartDay).padStart(2, "0")}`;
    case "CONTINUOUS":
    default:
      return "ALL";
  }
}

/** First day of the numbering period after the one containing `date`. */
export function nextPeriodStart(
  date: LocalDate,
  config: Pick<SchemeConfig, "resetPolicy" | "fyStartMonth" | "fyStartDay">,
): LocalDate | null {
  switch (config.resetPolicy) {
    case "CALENDAR_YEAR":
      return { year: date.year + 1, month: 1, day: 1 };
    case "MONTHLY":
      return date.month === 12
        ? { year: date.year + 1, month: 1, day: 1 }
        : { year: date.year, month: date.month + 1, day: 1 };
    case "FINANCIAL_YEAR":
      return {
        year: financialYearStart(date, config) + 1,
        month: config.fyStartMonth,
        day: config.fyStartDay,
      };
    default:
      return null;
  }
}

export type ScopeContext = {
  departmentId?: string | null;
  locationId?: string | null;
  businessUnitId?: string | null;
  projectCode?: string | null;
};

/**
 * Counter key for a scope. The second argument may be a department id
 * (the original signature) or the full scope context.
 */
export function scopeKeyFor(scope: NumberingScope, context: string | null | undefined | ScopeContext): string {
  const ctx: ScopeContext = typeof context === "object" && context !== null ? context : { departmentId: context ?? null };
  switch (scope) {
    case "DEPARTMENT":
      if (!ctx.departmentId) throw new NumberingError("Choose the originating department: this sequence numbers each department separately.");
      return `DEPT:${ctx.departmentId}`;
    case "LOCATION":
      if (!ctx.locationId) throw new NumberingError("Choose the location: this sequence numbers each location separately.");
      return `LOC:${ctx.locationId}`;
    case "BRANCH":
      if (!ctx.businessUnitId) throw new NumberingError("Choose the branch: this sequence numbers each branch separately.");
      return `BU:${ctx.businessUnitId}`;
    case "PROJECT":
      if (!ctx.projectCode) throw new NumberingError("Enter the project code: this sequence numbers each project separately.");
      return `PRJ:${ctx.projectCode}`;
    default:
      return "ORG";
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export class NumberingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NumberingError";
  }
}

export type RenderContext = {
  date: LocalDate;
  typeCode?: string | null;
  departmentCode?: string | null;
  divisionCode?: string | null;
  locationCode?: string | null;
  branchCode?: string | null;
  projectCode?: string | null;
};

export function padSequence(value: bigint | number, padding: number): string {
  // Minimum digits only: a value longer than the padding is never truncated.
  return BigInt(value).toString().padStart(Math.max(1, padding), "0");
}

export function renderReference(
  config: SchemeConfig,
  value: bigint | number,
  context: RenderContext,
): string {
  const parsed = parsePattern(config.pattern.trim());
  if (!parsed.ok) throw new NumberingError(parsed.error);
  const need = (token: NumberingToken, raw: string | null | undefined, missing: string) => {
    const trimmed = raw?.trim() ?? "";
    if (!trimmed) throw new NumberingError(missing);
    if (!VALUE_PATTERN.test(trimmed)) {
      throw new NumberingError(`The ${TOKEN_LABELS[token].toLowerCase()} "${trimmed}" contains characters a reference cannot use.`);
    }
    return trimmed;
  };
  return parsed.parts
    .map((part) => {
      if (part.kind === "text") return part.value;
      switch (part.token) {
        case "ORG":
          return need("ORG", config.orgCode, "The sequence has no organisation code.");
        case "PREFIX":
          return need("PREFIX", config.prefix, "The sequence has no prefix.");
        case "SUFFIX":
          return need("SUFFIX", config.suffix, "The sequence has no suffix.");
        case "TYPE":
          return need("TYPE", context.typeCode, "The reference type has no code.");
        case "DEPT":
          return need(
            "DEPT",
            context.departmentCode,
            "This reference includes the department code: choose an originating department that has a code.",
          );
        case "DIV":
          return need(
            "DIV",
            context.divisionCode,
            "This reference includes the division code: the originating department must sit in a division that has a code.",
          );
        case "LOC":
          return need("LOC", context.locationCode, "This reference includes the location code: choose a location that has a code.");
        case "BRANCH":
          return need("BRANCH", context.branchCode, "This reference includes the branch code: choose a branch that has a code.");
        case "PROJECT":
          return need("PROJECT", context.projectCode, "This reference includes the project code: enter the project code.");
        case "DD":
          return String(context.date.day).padStart(2, "0");
        case "YYYY":
          return String(context.date.year);
        case "YY":
          return String(context.date.year % 100).padStart(2, "0");
        case "MM":
          return String(context.date.month).padStart(2, "0");
        case "FY":
          return financialYearLabel(financialYearStart(context.date, config), config);
        case "SEQ":
          return padSequence(value, config.padding);
      }
    })
    .join("");
}

export type SchemePreview = {
  next: string | null;
  following: string[];
  nextPeriodFirst: string | null;
  nextPeriodStartsOn: LocalDate | null;
  error: string | null;
};

/**
 * What the sequence would issue next, without touching any counter.
 * `lastValue` is the counter for the current period (null = none yet, so the
 * starting number applies).
 */
export function previewScheme(
  config: SchemeConfig,
  lastValue: bigint | null,
  context: RenderContext,
  count = 3,
): SchemePreview {
  try {
    const start = BigInt(config.startValue);
    const next = lastValue === null ? start : lastValue + BigInt(1);
    const series = Array.from({ length: count }, (_, index) =>
      renderReference(config, next + BigInt(index), context),
    );
    const startsOn = nextPeriodStart(context.date, config);
    return {
      next: series[0] ?? null,
      following: series.slice(1),
      nextPeriodFirst: startsOn ? renderReference(config, start, { ...context, date: startsOn }) : null,
      nextPeriodStartsOn: startsOn,
      error: null,
    };
  } catch (error) {
    return {
      next: null,
      following: [],
      nextPeriodFirst: null,
      nextPeriodStartsOn: null,
      error: error instanceof Error ? error.message : "The pattern cannot be previewed.",
    };
  }
}

/** Sample values used by the settings preview when no record is in hand. */
export const SAMPLE_CONTEXT: Omit<RenderContext, "date"> = {
  typeCode: "BN",
  departmentCode: "HR",
  divisionCode: "ADMIN",
  locationCode: "HQ",
  branchCode: "MAIN",
  projectCode: "PRJ01",
};

/** Project codes: 1–20 capital letters, digits or hyphens. */
export function normaliseProjectCode(value: unknown): string | null {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code) ? code : null;
}

export function coerceResetPolicy(value: unknown): ResetPolicy {
  return (RESET_POLICIES as readonly unknown[]).includes(value) ? (value as ResetPolicy) : "CONTINUOUS";
}
export function coerceFyFormat(value: unknown): FyFormat {
  return (FY_FORMATS as readonly unknown[]).includes(value) ? (value as FyFormat) : "YYYY/YYYY";
}
export function coerceScope(value: unknown): NumberingScope {
  return (NUMBERING_SCOPES as readonly unknown[]).includes(value) ? (value as NumberingScope) : "ORGANISATION";
}

/** Prisma row → SchemeConfig. */
export function schemeConfigFromRow(row: {
  pattern: string;
  prefix: string | null;
  orgCode: string | null;
  suffix: string | null;
  padding: number;
  resetPolicy: string;
  fyStartMonth: number;
  fyStartDay: number;
  fyFormat: string;
  scope: string;
  startValue: number;
}): SchemeConfig {
  return {
    pattern: row.pattern,
    prefix: row.prefix,
    orgCode: row.orgCode,
    suffix: row.suffix,
    padding: row.padding,
    resetPolicy: coerceResetPolicy(row.resetPolicy),
    fyStartMonth: row.fyStartMonth,
    fyStartDay: row.fyStartDay,
    fyFormat: coerceFyFormat(row.fyFormat),
    scope: coerceScope(row.scope),
    startValue: row.startValue,
  };
}

export function formatLocalDate(date: LocalDate): string {
  return `${String(date.day).padStart(2, "0")}/${String(date.month).padStart(2, "0")}/${date.year}`;
}
