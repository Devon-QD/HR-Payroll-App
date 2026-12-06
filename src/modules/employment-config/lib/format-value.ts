/**
 * Display formatting for typed values. Pure and client-safe: the record
 * page, the register and the configuration preview format through here.
 */
import { formatDisplayDate, formatDisplayDateTime, formatMoney } from "@/src/lib/format";

import type { CustomFieldDefinition } from "./catalog";
import type { StoredValue } from "./field-values";

/** Names for EMPLOYEE_REF / POSITION_REF / DEPARTMENT_REF / DOCUMENT_REF / FILE ids. */
export type ReferenceNames = ReadonlyMap<string, string>;

function optionLabel(definition: Pick<CustomFieldDefinition, "options">, value: string): string {
  return definition.options.find((option) => option.value === value)?.label ?? value;
}

function formatNumber(value: string, maximumFractionDigits = 6): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return number.toLocaleString("en-US", { maximumFractionDigits });
}

/** Formatted custom value, or null when nothing is stored. */
export function formatCustomValue(
  definition: Pick<CustomFieldDefinition, "fieldType" | "options">,
  stored: StoredValue | null | undefined,
  options: { references?: ReferenceNames; currency?: string } = {},
): string | null {
  if (!stored) return null;
  switch (definition.fieldType) {
    case "TEXT":
    case "LONG_TEXT":
    case "URL":
      return stored.valueText;
    case "INTEGER":
    case "DECIMAL":
      return stored.valueNumber === null ? null : formatNumber(stored.valueNumber);
    case "PERCENTAGE":
      return stored.valueNumber === null ? null : `${formatNumber(stored.valueNumber, 4)}%`;
    case "CURRENCY":
      return stored.valueNumber === null
        ? null
        : formatMoney(stored.valueNumber, options.currency ? { currency: options.currency } : undefined);
    case "DATE":
      return stored.valueDate ? formatDisplayDate(stored.valueDate) : null;
    case "DATETIME":
      return stored.valueDateTime ? formatDisplayDateTime(stored.valueDateTime) : null;
    case "BOOLEAN":
      return stored.valueBoolean === null ? null : stored.valueBoolean ? "Yes" : "No";
    case "SELECT":
      return stored.valueText ? optionLabel(definition, stored.valueText) : null;
    case "MULTI_SELECT":
      return stored.valueList.length ? stored.valueList.map((value) => optionLabel(definition, value)).join(", ") : null;
    case "EMPLOYEE_REF":
    case "POSITION_REF":
    case "DEPARTMENT_REF":
    case "DOCUMENT_REF":
    case "FILE":
      if (!stored.valueRefId) return null;
      // A reference whose target is gone (or out of scope) still shows that
      // something is recorded, without leaking another record's name.
      return options.references?.get(stored.valueRefId) ?? "Recorded (not available)";
  }
}

/** Download links for the FILE values on a record (the route checks access). */
export function fileValueLinks(
  employeeId: string,
  recordId: string | null,
  customFields: readonly Pick<CustomFieldDefinition, "key" | "fieldType">[],
  values: ReadonlyMap<string, StoredValue>,
): Record<string, string> {
  const links: Record<string, string> = {};
  if (!recordId) return links;
  for (const field of customFields) {
    if (field.fieldType !== "FILE" || !values.get(field.key)?.valueRefId) continue;
    links[field.key] = `/people/employees/${encodeURIComponent(employeeId)}/employment-records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(field.key)}`;
  }
  return links;
}

/** "2 years 3 months", "11 months", "45 days" between two ISO dates (end inclusive). */
export function formatDuration(startIso: string, endIso: string | null): string | null {
  if (!endIso) return null;
  const start = new Date(`${startIso}T00:00:00.000Z`);
  const end = new Date(`${endIso}T00:00:00.000Z`);
  if (!(end.getTime() >= start.getTime())) return null;
  const inclusiveEnd = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  let months =
    (inclusiveEnd.getUTCFullYear() - start.getUTCFullYear()) * 12 + (inclusiveEnd.getUTCMonth() - start.getUTCMonth());
  if (inclusiveEnd.getUTCDate() < start.getUTCDate()) months -= 1;
  if (months < 1) {
    const days = Math.round((inclusiveEnd.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
    return days === 1 ? "1 day" : `${days} days`;
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts: string[] = [];
  if (years) parts.push(years === 1 ? "1 year" : `${years} years`);
  if (rest) parts.push(rest === 1 ? "1 month" : `${rest} months`);
  return parts.join(" ");
}
