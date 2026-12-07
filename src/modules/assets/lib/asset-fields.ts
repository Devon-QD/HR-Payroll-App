/**
 * Configurable asset categories and their fields (slice 1b). Client-safe and
 * pure: the registration form uses it to show the right fields, and the
 * server uses the same rules to check what was submitted.
 */
import { ASSET_CATEGORIES, type AssetCategoryValue } from "@/src/modules/assets/lib/asset-enums";

export const ASSET_FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "SELECT", "BOOLEAN"] as const;
export type AssetFieldType = (typeof ASSET_FIELD_TYPES)[number];

export const ASSET_FIELD_TYPE_LABELS: Record<AssetFieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  SELECT: "Choice from a list",
  BOOLEAN: "Yes / no",
};

export function isAssetFieldType(value: string): value is AssetFieldType {
  return (ASSET_FIELD_TYPES as readonly string[]).includes(value);
}

/** Which add form shows a field (phase B). Same values as the database check. */
export const FIELD_ENTRY_LEVELS = ["STANDARD", "ADVANCED"] as const;
export type FieldEntryLevel = (typeof FIELD_ENTRY_LEVELS)[number];

export const FIELD_ENTRY_LEVEL_LABELS: Record<FieldEntryLevel, string> = {
  STANDARD: "Standard and Advanced Add",
  ADVANCED: "Advanced Add only",
};

/**
 * The entry level to store: a required field is always on Standard Add, so a
 * record entered the quick way is never missing something it must have.
 */
export function effectiveEntryLevel(value: string | null | undefined, required: boolean): FieldEntryLevel {
  if (required) return "STANDARD";
  return value === "ADVANCED" ? "ADVANCED" : "STANDARD";
}

/** A unit label for a number field: 1–20 characters, or none. */
export function cleanFieldUnit(fieldType: string, raw: string | null | undefined): string | null {
  if (fieldType !== "NUMBER") return null;
  const unit = (raw ?? "").trim();
  return unit ? unit.slice(0, 20) : null;
}

/** Same rule as the database CHECK constraint. */
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** Category and group codes: upper case, digits, underscore. */
export const SETUP_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,39}$/;

/** Form input name for an attribute value. */
export const attributeInputName = (key: string) => `attr.${key}`;

export type CategoryNode = {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  managementGroupId: string | null;
  legacyCategory: string | null;
  isActive: boolean;
  sortOrder: number;
};

export type FieldDefinition = {
  id: string;
  categoryDefinitionId: string;
  key: string;
  label: string;
  fieldType: AssetFieldType;
  required: boolean;
  options: string[];
  helpText: string | null;
  /** Absent on rows read before phase B: treated as STANDARD. */
  entryLevel?: FieldEntryLevel;
  unit?: string | null;
  isActive: boolean;
  sortOrder: number;
};

/** The category and its ancestors, nearest first. Stops on a loop. */
export function ancestry(categoryId: string, nodes: readonly CategoryNode[]): CategoryNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chain: CategoryNode[] = [];
  const seen = new Set<string>();
  let current = byId.get(categoryId);
  while (current && !seen.has(current.id)) {
    chain.push(current);
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

/** True if making `parentId` the parent of `categoryId` would form a loop. */
export function wouldCreateCycle(
  categoryId: string,
  parentId: string | null,
  nodes: readonly CategoryNode[],
): boolean {
  if (!parentId) return false;
  return ancestry(parentId, nodes).some((node) => node.id === categoryId);
}

/**
 * The built-in category an asset in this category is stored under, so every
 * screen and report that still reads the built-in category keeps working.
 * Nearest ancestor with one wins; otherwise OTHER.
 */
export function legacyCategoryFor(
  categoryId: string,
  nodes: readonly CategoryNode[],
): AssetCategoryValue {
  const found = ancestry(categoryId, nodes).find((node) => node.legacyCategory)?.legacyCategory;
  return (ASSET_CATEGORIES as readonly string[]).includes(found ?? "")
    ? (found as AssetCategoryValue)
    : "OTHER";
}

/** The owning group: the category's own, else its nearest ancestor's. */
export function groupFor(categoryId: string, nodes: readonly CategoryNode[]): string | null {
  return ancestry(categoryId, nodes).find((node) => node.managementGroupId)?.managementGroupId ?? null;
}

/**
 * Fields an asset in this category has: inherited from ancestors first, then
 * its own. A child field with the same key overrides the parent's.
 */
export function effectiveFields(
  categoryId: string,
  nodes: readonly CategoryNode[],
  fields: readonly FieldDefinition[],
): FieldDefinition[] {
  const chain = ancestry(categoryId, nodes).reverse();
  const byKey = new Map<string, FieldDefinition>();
  for (const node of chain) {
    fields
      .filter((field) => field.categoryDefinitionId === node.id && field.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label))
      .forEach((field) => {
        byKey.delete(field.key);
        byKey.set(field.key, field);
      });
  }
  return [...byKey.values()];
}

/** Categories in tree order with their depth (for indented selects). */
export function categoryTreeOrder(
  nodes: readonly CategoryNode[],
): Array<CategoryNode & { depth: number }> {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string | null, CategoryNode[]>();
  for (const node of nodes) {
    // Orphans (parent missing) show at the top level.
    const parent = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const out: Array<CategoryNode & { depth: number }> = [];
  const seen = new Set<string>();
  const visit = (parentId: string | null, depth: number) => {
    const list = [...(children.get(parentId) ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
    );
    for (const node of list) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push({ ...node, depth });
      visit(node.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

export type AttributeValue = string | number | boolean;
export type AttributeValues = Record<string, AttributeValue>;

export type AttributeValidation =
  | { ok: true; values: AttributeValues }
  | { ok: false; errors: Record<string, string> };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Check submitted values against the category's fields. Blank optional values
 * are left out; anything not defined for the category is ignored.
 */
export function validateAttributes(
  fields: readonly FieldDefinition[],
  read: (inputName: string) => string,
  /** Values already stored: a choice since removed from the list may be kept. */
  previous: Record<string, unknown> | null = null,
): AttributeValidation {
  const values: AttributeValues = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const raw = read(attributeInputName(field.key)).trim();
    if (field.fieldType === "BOOLEAN") {
      // A checkbox: absent means no.
      values[field.key] = raw === "on" || raw === "true" || raw === "yes";
      continue;
    }
    if (!raw) {
      if (field.required) errors[field.key] = `${field.label} is required.`;
      continue;
    }
    if (raw.length > 500) {
      errors[field.key] = `${field.label} is too long (500 characters at most).`;
      continue;
    }
    switch (field.fieldType) {
      case "NUMBER": {
        const number = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(number)) errors[field.key] = `${field.label} must be a number.`;
        else values[field.key] = number;
        break;
      }
      case "DATE": {
        const parsed = new Date(`${raw}T00:00:00.000Z`);
        if (!DATE_PATTERN.test(raw) || Number.isNaN(parsed.getTime())) {
          errors[field.key] = `${field.label}: use YYYY-MM-DD.`;
        } else values[field.key] = raw;
        break;
      }
      case "SELECT":
        if (!field.options.includes(raw) && previous?.[field.key] !== raw) {
          errors[field.key] = `Choose a listed ${field.label}.`;
        }
        else values[field.key] = raw;
        break;
      default:
        values[field.key] = raw;
    }
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, values };
}

/**
 * The attributes to store after an edit: values for the category's fields
 * are replaced (a cleared field is removed); values for fields the category
 * no longer has are kept, never silently dropped.
 */
export function mergeAttributes(
  previous: Record<string, unknown> | null,
  fields: readonly Pick<FieldDefinition, "key">[],
  values: AttributeValues,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...(previous ?? {}) };
  for (const field of fields) delete merged[field.key];
  return { ...merged, ...values };
}

/** How a stored value reads on screen. */
export function formatAttributeValue(field: Pick<FieldDefinition, "fieldType" | "unit">, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field.fieldType === "BOOLEAN") return value === true ? "Yes" : "No";
  if (field.fieldType === "NUMBER" && field.unit) return `${String(value)} ${field.unit}`;
  return String(value);
}

/** Parse the options textarea: one per line, trimmed, unique, non-empty. */
export function parseFieldOptions(raw: string): string[] {
  return [...new Set(raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
}
