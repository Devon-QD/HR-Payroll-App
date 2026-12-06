/**
 * The field catalogue: standard fields plus the organisation's custom field
 * definitions, with labels resolved and access levels attached. Everything
 * that renders or validates a field looks it up here by its stable key.
 */
import type { EmploymentConfigDocument } from "./config-document";
import {
  type EmploymentFieldType,
  type FieldOption,
  type FieldValidation,
  isEmploymentFieldType,
  parseFieldOptions,
  parseFieldValidation,
} from "./field-types";
import {
  type AccessLevel,
  type RecordKind,
  type StandardField,
  type Surface,
  STANDARD_FIELDS,
  standardSurfaceAllowed,
} from "./standard-fields";

export type CustomFieldDefinition = {
  id: string;
  key: string;
  label: string;
  description: string | null;
  helpText: string | null;
  fieldType: EmploymentFieldType;
  options: FieldOption[];
  validation: FieldValidation;
  defaultValue: string | null;
  defaultSection: string;
  accessLevel: AccessLevel;
  reportable: boolean;
  filterable: boolean;
  isLibrary: boolean;
  isActive: boolean;
};

export function toCustomFieldDefinition(row: {
  id: string;
  key: string;
  label: string;
  description: string | null;
  helpText: string | null;
  fieldType: string;
  options: unknown;
  validation: unknown;
  defaultValue: string | null;
  defaultSection: string;
  accessLevel: string;
  reportable: boolean;
  filterable: boolean;
  isLibrary: boolean;
  isActive: boolean;
}): CustomFieldDefinition {
  return {
    id: row.id,
    key: row.key,
    label: row.label,
    description: row.description,
    helpText: row.helpText,
    fieldType: isEmploymentFieldType(row.fieldType) ? row.fieldType : "TEXT",
    options: parseFieldOptions(row.options),
    validation: parseFieldValidation(row.validation),
    defaultValue: row.defaultValue,
    defaultSection: row.defaultSection,
    accessLevel:
      row.accessLevel === "REMUNERATION" || row.accessLevel === "HR_ONLY" ? row.accessLevel : "ALL",
    reportable: row.reportable,
    filterable: row.filterable,
    isLibrary: row.isLibrary,
    isActive: row.isActive,
  };
}

export type CatalogField = {
  key: string;
  label: string;
  /** Label before any organisation override. */
  defaultLabel: string;
  description: string | null;
  source: "standard" | "custom";
  kind: "value" | "derived" | "widget";
  valueType: EmploymentFieldType | null;
  access: AccessLevel;
  recordKinds: readonly RecordKind[];
  defaultSpan: 1 | 2 | 3 | 4;
  emptyText: string | null;
  standard?: StandardField;
  custom?: CustomFieldDefinition;
};

export type FieldCatalog = ReadonlyMap<string, CatalogField>;

const BOTH: readonly RecordKind[] = ["CONTRACT", "CONCURRENT"];

export function buildCatalog(
  document: Pick<EmploymentConfigDocument, "fieldLabels">,
  customFields: readonly CustomFieldDefinition[],
): FieldCatalog {
  const catalog = new Map<string, CatalogField>();
  for (const field of STANDARD_FIELDS) {
    catalog.set(field.key, {
      key: field.key,
      label: document.fieldLabels[field.key] ?? field.label,
      defaultLabel: field.label,
      description: field.description,
      source: "standard",
      kind: field.kind,
      valueType: field.valueType ?? null,
      access: field.access,
      recordKinds: field.recordKinds,
      defaultSpan: field.defaultSpan ?? 1,
      emptyText: field.emptyText ?? null,
      standard: field,
    });
  }
  for (const field of customFields) {
    if (!field.isActive || catalog.has(field.key)) continue;
    catalog.set(field.key, {
      key: field.key,
      label: field.label,
      defaultLabel: field.label,
      description: field.description,
      source: "custom",
      kind: "value",
      valueType: field.fieldType,
      access: field.accessLevel,
      recordKinds: BOTH,
      defaultSpan: field.fieldType === "LONG_TEXT" ? 4 : 1,
      emptyText: null,
      custom: field,
    });
  }
  return catalog;
}

export function surfaceAllowed(field: CatalogField, surface: Surface): boolean {
  if (field.standard) return standardSurfaceAllowed(field.standard, surface);
  if (surface === "register") return field.custom?.fieldType !== "LONG_TEXT" && field.custom?.fieldType !== "FILE";
  return true;
}

export type ViewerAccess = {
  /** contracts.remuneration.view, or the employee viewing their own record. */
  remuneration: boolean;
  /** contracts.manage / people.manage. */
  hr: boolean;
};

/** Field-level permission. Configuration can never widen this. */
export function canReadField(field: Pick<CatalogField, "access">, access: ViewerAccess): boolean {
  switch (field.access) {
    case "ALL":
      return true;
    case "REMUNERATION":
      return access.remuneration;
    case "HR_ONLY":
      return access.hr;
  }
}
