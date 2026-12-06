/**
 * Typed custom-field values: parse what the form submitted, validate it
 * against the definition, and format a stored value for display. Pure; the
 * server uses it before writing EmploymentFieldValue rows.
 */
import type { CustomFieldDefinition } from "./catalog";
import type { ConditionValue } from "./conditions";
import { PERMITTED_FORMATS, valueColumnFor } from "./field-types";

export type StoredValue = {
  valueText: string | null;
  /** Decimal as a string (no float rounding). */
  valueNumber: string | null;
  /** YYYY-MM-DD */
  valueDate: string | null;
  /** ISO timestamp */
  valueDateTime: string | null;
  valueBoolean: boolean | null;
  valueList: string[];
  valueRefId: string | null;
};

export function emptyStoredValue(): StoredValue {
  return {
    valueText: null,
    valueNumber: null,
    valueDate: null,
    valueDateTime: null,
    valueBoolean: null,
    valueList: [],
    valueRefId: null,
  };
}

export function isStoredValueEmpty(value: StoredValue | null | undefined): boolean {
  if (!value) return true;
  return (
    value.valueText === null &&
    value.valueNumber === null &&
    value.valueDate === null &&
    value.valueDateTime === null &&
    value.valueBoolean === null &&
    value.valueList.length === 0 &&
    value.valueRefId === null
  );
}

/** Form input name for a custom field. */
export const customFieldInputName = (key: string) => `cf.${key}`;

export type ParseResult =
  | { ok: true; value: StoredValue | null }
  | { ok: false; error: string };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Parses one field's submitted input. `raw` is every submitted string for
 * the input name (several only for MULTI_SELECT). Returns `value: null` for
 * an empty input (required-ness is checked by the caller, which knows the
 * model's rules).
 */
export function parseFieldInput(
  definition: Pick<CustomFieldDefinition, "fieldType" | "options" | "validation" | "label">,
  raw: readonly string[],
  today: string,
): ParseResult {
  const { fieldType, validation, label } = definition;
  const first = (raw[0] ?? "").trim();
  const value = emptyStoredValue();

  switch (fieldType) {
    case "TEXT":
    case "LONG_TEXT":
    case "URL": {
      if (!first) return { ok: true, value: null };
      const text = fieldType === "LONG_TEXT" ? (raw[0] ?? "").trim() : first;
      if (validation.minLength !== undefined && text.length < validation.minLength) {
        return { ok: false, error: `${label} must be at least ${validation.minLength} characters.` };
      }
      const maxLength = validation.maxLength ?? (fieldType === "LONG_TEXT" ? 4000 : 500);
      if (text.length > maxLength) {
        return { ok: false, error: `${label} must be at most ${maxLength} characters.` };
      }
      if (fieldType === "URL") {
        try {
          const url = new URL(text);
          if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
        } catch {
          return { ok: false, error: `${label} must be a web address starting with https://.` };
        }
      }
      if (validation.format && !PERMITTED_FORMATS[validation.format].pattern.test(text)) {
        return { ok: false, error: `${label}: ${PERMITTED_FORMATS[validation.format].label.toLowerCase()}.` };
      }
      value.valueText = text;
      return { ok: true, value };
    }
    case "INTEGER":
    case "DECIMAL":
    case "CURRENCY":
    case "PERCENTAGE": {
      if (!first) return { ok: true, value: null };
      const normalised = first.replace(/,/g, "");
      const pattern = fieldType === "INTEGER" ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/;
      if (!pattern.test(normalised)) {
        return {
          ok: false,
          error: fieldType === "INTEGER" ? `${label} must be a whole number.` : `${label} must be a number.`,
        };
      }
      const number = Number(normalised);
      const decimals = normalised.split(".")[1]?.length ?? 0;
      if (fieldType === "CURRENCY" && decimals > 2) {
        return { ok: false, error: `${label} may have at most 2 decimal places.` };
      }
      if (decimals > 6 || Math.abs(number) >= 1e14) {
        return { ok: false, error: `${label} is out of range.` };
      }
      const min = validation.minValue ?? (fieldType === "PERCENTAGE" ? 0 : undefined);
      const max = validation.maxValue ?? (fieldType === "PERCENTAGE" ? 100 : undefined);
      if (min !== undefined && number < min) return { ok: false, error: `${label} must be at least ${min}.` };
      if (max !== undefined && number > max) return { ok: false, error: `${label} must be at most ${max}.` };
      value.valueNumber = normalised;
      return { ok: true, value };
    }
    case "DATE": {
      if (!first) return { ok: true, value: null };
      if (!validDate(first)) return { ok: false, error: `${label} must be a valid date.` };
      if (validation.minDate && first < validation.minDate) {
        return { ok: false, error: `${label} cannot be before ${validation.minDate}.` };
      }
      if (validation.maxDate && first > validation.maxDate) {
        return { ok: false, error: `${label} cannot be after ${validation.maxDate}.` };
      }
      if (validation.dateWindow === "past" && first > today) {
        return { ok: false, error: `${label} cannot be in the future.` };
      }
      if (validation.dateWindow === "future" && first < today) {
        return { ok: false, error: `${label} cannot be in the past.` };
      }
      value.valueDate = first;
      return { ok: true, value };
    }
    case "DATETIME": {
      if (!first) return { ok: true, value: null };
      const parsed = new Date(first);
      if (Number.isNaN(parsed.getTime())) return { ok: false, error: `${label} must be a valid date and time.` };
      const day = parsed.toISOString().slice(0, 10);
      if (validation.minDate && day < validation.minDate) {
        return { ok: false, error: `${label} cannot be before ${validation.minDate}.` };
      }
      if (validation.maxDate && day > validation.maxDate) {
        return { ok: false, error: `${label} cannot be after ${validation.maxDate}.` };
      }
      value.valueDateTime = parsed.toISOString();
      return { ok: true, value };
    }
    case "BOOLEAN": {
      if (!first) return { ok: true, value: null };
      if (first !== "true" && first !== "false") return { ok: false, error: `Choose yes or no for ${label}.` };
      value.valueBoolean = first === "true";
      return { ok: true, value };
    }
    case "SELECT": {
      if (!first) return { ok: true, value: null };
      if (!definition.options.some((option) => option.value === first)) {
        return { ok: false, error: `Choose one of the listed options for ${label}.` };
      }
      value.valueText = first;
      return { ok: true, value };
    }
    case "MULTI_SELECT": {
      const chosen = [...new Set(raw.map((entry) => entry.trim()).filter(Boolean))];
      if (chosen.length === 0) return { ok: true, value: null };
      const allowed = new Set(definition.options.map((option) => option.value));
      if (chosen.some((entry) => !allowed.has(entry))) {
        return { ok: false, error: `Choose only listed options for ${label}.` };
      }
      // Keep the administrator's option order.
      value.valueList = definition.options.map((option) => option.value).filter((option) => chosen.includes(option));
      return { ok: true, value };
    }
    case "EMPLOYEE_REF":
    case "POSITION_REF":
    case "DEPARTMENT_REF":
    case "DOCUMENT_REF":
    case "FILE": {
      if (!first) return { ok: true, value: null };
      if (!/^[A-Za-z0-9_-]{6,64}$/.test(first)) return { ok: false, error: `${label} is not a valid selection.` };
      // Existence and organisation scope are checked on the server.
      value.valueRefId = first;
      return { ok: true, value };
    }
  }
}

/** The value a condition sees for a stored custom value. */
export function conditionValueOf(
  definition: Pick<CustomFieldDefinition, "fieldType">,
  stored: StoredValue | null | undefined,
): ConditionValue {
  if (!stored) return null;
  switch (valueColumnFor(definition.fieldType)) {
    case "valueText":
      return stored.valueText;
    case "valueNumber":
      return stored.valueNumber;
    case "valueDate":
      return stored.valueDate;
    case "valueDateTime":
      return stored.valueDateTime;
    case "valueBoolean":
      return stored.valueBoolean;
    case "valueList":
      return stored.valueList;
    case "valueRefId":
      return stored.valueRefId;
  }
}

/** Value for the form input (`defaultValue`). Lists use `valueList`. */
export function inputValueOf(
  definition: Pick<CustomFieldDefinition, "fieldType">,
  stored: StoredValue | null | undefined,
): string {
  if (!stored) return "";
  if (definition.fieldType === "DATETIME") return stored.valueDateTime ? stored.valueDateTime.slice(0, 16) : "";
  if (definition.fieldType === "BOOLEAN") return stored.valueBoolean === null ? "" : String(stored.valueBoolean);
  const value = conditionValueOf(definition, stored);
  if (Array.isArray(value)) return value.join(", ");
  return value === null || value === undefined ? "" : String(value);
}

/** Same value? Used to skip no-op writes and to describe audit changes. */
export function sameStoredValue(a: StoredValue | null, b: StoredValue | null): boolean {
  const left = a ?? emptyStoredValue();
  const right = b ?? emptyStoredValue();
  return (
    left.valueText === right.valueText &&
    (left.valueNumber === null || right.valueNumber === null
      ? left.valueNumber === right.valueNumber
      : Number(left.valueNumber) === Number(right.valueNumber)) &&
    left.valueDate === right.valueDate &&
    left.valueDateTime === right.valueDateTime &&
    left.valueBoolean === right.valueBoolean &&
    left.valueRefId === right.valueRefId &&
    left.valueList.join("\u0000") === right.valueList.join("\u0000")
  );
}

/** Converts a database row to a StoredValue. */
export function storedValueFromRow(row: {
  valueText: string | null;
  valueNumber: { toString(): string } | null;
  valueDate: Date | null;
  valueDateTime: Date | null;
  valueBoolean: boolean | null;
  valueList: string[];
  valueRefId: string | null;
}): StoredValue {
  return {
    valueText: row.valueText,
    valueNumber: row.valueNumber === null ? null : stripTrailingZeros(row.valueNumber.toString()),
    valueDate: row.valueDate ? row.valueDate.toISOString().slice(0, 10) : null,
    valueDateTime: row.valueDateTime ? row.valueDateTime.toISOString() : null,
    valueBoolean: row.valueBoolean,
    valueList: row.valueList ?? [],
    valueRefId: row.valueRefId,
  };
}

function stripTrailingZeros(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}
