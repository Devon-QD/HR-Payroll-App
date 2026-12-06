/**
 * Employment field data types. Client-safe and pure: the contract form, the
 * server action and the overview renderer all use these definitions, so a
 * value is parsed, validated and displayed the same way everywhere.
 */

export const EMPLOYMENT_FIELD_TYPES = [
  "TEXT",
  "LONG_TEXT",
  "INTEGER",
  "DECIMAL",
  "CURRENCY",
  "PERCENTAGE",
  "DATE",
  "DATETIME",
  "BOOLEAN",
  "SELECT",
  "MULTI_SELECT",
  "EMPLOYEE_REF",
  "POSITION_REF",
  "DEPARTMENT_REF",
  "DOCUMENT_REF",
  "FILE",
  "URL",
] as const;

export type EmploymentFieldType = (typeof EMPLOYMENT_FIELD_TYPES)[number];

export const EMPLOYMENT_FIELD_TYPE_LABELS: Record<EmploymentFieldType, string> = {
  TEXT: "Single-line text",
  LONG_TEXT: "Multi-line text",
  INTEGER: "Whole number",
  DECIMAL: "Decimal number",
  CURRENCY: "Currency amount",
  PERCENTAGE: "Percentage",
  DATE: "Date",
  DATETIME: "Date and time",
  BOOLEAN: "Yes / no",
  SELECT: "Dropdown (one choice)",
  MULTI_SELECT: "Dropdown (several choices)",
  EMPLOYEE_REF: "Employee",
  POSITION_REF: "Position",
  DEPARTMENT_REF: "Department",
  DOCUMENT_REF: "Employee document",
  FILE: "File attachment",
  URL: "Web address (URL)",
};

export function isEmploymentFieldType(value: string): value is EmploymentFieldType {
  return (EMPLOYMENT_FIELD_TYPES as readonly string[]).includes(value);
}

export type ValueColumn =
  | "valueText"
  | "valueNumber"
  | "valueDate"
  | "valueDateTime"
  | "valueBoolean"
  | "valueList"
  | "valueRefId";

export function valueColumnFor(type: EmploymentFieldType): ValueColumn {
  switch (type) {
    case "TEXT":
    case "LONG_TEXT":
    case "SELECT":
    case "URL":
      return "valueText";
    case "INTEGER":
    case "DECIMAL":
    case "CURRENCY":
    case "PERCENTAGE":
      return "valueNumber";
    case "DATE":
      return "valueDate";
    case "DATETIME":
      return "valueDateTime";
    case "BOOLEAN":
      return "valueBoolean";
    case "MULTI_SELECT":
      return "valueList";
    case "EMPLOYEE_REF":
    case "POSITION_REF":
    case "DEPARTMENT_REF":
    case "DOCUMENT_REF":
    case "FILE":
      return "valueRefId";
  }
}

export const NUMERIC_TYPES: ReadonlySet<EmploymentFieldType> = new Set([
  "INTEGER",
  "DECIMAL",
  "CURRENCY",
  "PERCENTAGE",
]);

export const OPTION_TYPES: ReadonlySet<EmploymentFieldType> = new Set([
  "SELECT",
  "MULTI_SELECT",
]);

export const REFERENCE_TYPES: ReadonlySet<EmploymentFieldType> = new Set([
  "EMPLOYEE_REF",
  "POSITION_REF",
  "DEPARTMENT_REF",
  "DOCUMENT_REF",
  "FILE",
]);

/** Types whose values may be held unique across records. */
export const UNIQUE_CAPABLE_TYPES: ReadonlySet<EmploymentFieldType> = new Set([
  "TEXT",
  "INTEGER",
  "URL",
]);

export type FieldOption = { value: string; label: string };

export type FieldValidation = {
  minValue?: number;
  maxValue?: number;
  minLength?: number;
  maxLength?: number;
  /** One of PERMITTED_FORMATS keys (no free regex: admins never run code). */
  format?: PermittedFormat;
  minDate?: string;
  maxDate?: string;
  /** "past" | "future": relative to the save date. */
  dateWindow?: "past" | "future";
  unique?: boolean;
};

/**
 * Formats administrators may require. Fixed patterns only: configuration
 * never carries executable code or arbitrary regular expressions.
 */
export const PERMITTED_FORMATS = {
  ALPHANUMERIC: { label: "Letters and digits only", pattern: /^[A-Za-z0-9]+$/ },
  REFERENCE: {
    label: "Reference (letters, digits, / - . and spaces)",
    pattern: /^[A-Za-z0-9][A-Za-z0-9/.\- ]*$/,
  },
  DIGITS: { label: "Digits only", pattern: /^[0-9]+$/ },
  UPPERCASE_CODE: { label: "Upper-case code", pattern: /^[A-Z0-9_\-/]+$/ },
} as const;

export type PermittedFormat = keyof typeof PERMITTED_FORMATS;

export function isPermittedFormat(value: unknown): value is PermittedFormat {
  return typeof value === "string" && value in PERMITTED_FORMATS;
}

export function parseFieldOptions(raw: unknown): FieldOption[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const options: FieldOption[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const value = String((entry as { value?: unknown }).value ?? "").trim();
    const label = String((entry as { label?: unknown }).label ?? value).trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({ value, label: label || value });
  }
  return options;
}

export function parseFieldValidation(raw: unknown): FieldValidation {
  if (!raw || typeof raw !== "object") return {};
  const source = raw as Record<string, unknown>;
  const out: FieldValidation = {};
  const num = (key: string) => {
    const value = source[key];
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  };
  const date = (key: string) => {
    const value = source[key];
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
  };
  const minValue = num("minValue");
  const maxValue = num("maxValue");
  const minLength = num("minLength");
  const maxLength = num("maxLength");
  if (minValue !== undefined) out.minValue = minValue;
  if (maxValue !== undefined) out.maxValue = maxValue;
  if (minLength !== undefined) out.minLength = Math.max(0, Math.floor(minLength));
  if (maxLength !== undefined) out.maxLength = Math.max(1, Math.floor(maxLength));
  if (isPermittedFormat(source.format)) out.format = source.format;
  const minDate = date("minDate");
  const maxDate = date("maxDate");
  if (minDate) out.minDate = minDate;
  if (maxDate) out.maxDate = maxDate;
  if (source.dateWindow === "past" || source.dateWindow === "future") {
    out.dateWindow = source.dateWindow;
  }
  if (source.unique === true) out.unique = true;
  return out;
}

/** Same rule as the database CHECK constraint. */
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{1,47}$/;
/** Same rule as the database CHECK constraint on employment model codes. */
export const MODEL_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,39}$/;

/** Suggests a stable key from a label ("Cabinet Minute Ref." → cabinet_minute_ref). */
export function suggestFieldKey(label: string): string {
  const base = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  if (!base) return "";
  return /^[a-z]/.test(base) ? base : `f_${base}`.slice(0, 48);
}
