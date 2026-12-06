/**
 * Resolves what the overview sections and Quick Facts show for one record.
 * Pure: the record page and the configuration preview call the same
 * function, so the preview cannot behave differently from production.
 */
import { canReadField, type FieldCatalog, surfaceAllowed, type ViewerAccess } from "./catalog";
import { allConditionsHold, type ConditionValues } from "./conditions";
import type { EmptyDisplay, ModelLayout, Span } from "./config-document";
import { QUICK_FACT_GROUP_LABELS, type RecordKind, SECTION_LABELS } from "./standard-fields";

export type ResolvedCell = {
  field: string;
  label: string;
  span: Span;
  kind: "value" | "widget";
  /** Formatted value, or the empty text to show. */
  text: string | null;
  isEmpty: boolean;
  multiline: boolean;
};

export type ResolvedRow = { cells: ResolvedCell[] };

export type ResolvedSection = {
  key: string;
  label: string;
  collapsed: boolean;
  rows: ResolvedRow[];
};

export type ResolvedFact = { field: string; label: string; text: string | null; isEmpty: boolean };
export type ResolvedFactGroup = { key: string; label: string; facts: ResolvedFact[] };

export type DisplayContext = {
  layout: ModelLayout;
  catalog: FieldCatalog;
  recordKind: RecordKind;
  access: ViewerAccess;
  /** Raw values used by conditions (stable keys). */
  conditionValues: ConditionValues;
  /** Formatted values by field key; null/absent = empty. */
  displayValues: Readonly<Record<string, string | null | undefined>>;
  /** Widgets that have something to show for this record. */
  widgetsWithContent: ReadonlySet<string>;
  emptyFieldDisplay: EmptyDisplay;
};

function emptyText(mode: EmptyDisplay, fieldEmptyText: string | null): string | null {
  switch (mode) {
    case "HIDE":
      return null;
    case "DASH":
      return fieldEmptyText ?? "—";
    case "NOT_RECORDED":
      return fieldEmptyText ?? "Not recorded";
    case "NOT_APPLICABLE":
      return fieldEmptyText ?? "Not applicable";
  }
}

function fieldVisible(context: DisplayContext, key: string): boolean {
  const field = context.catalog.get(key);
  if (!field) return false;
  if (!field.recordKinds.includes(context.recordKind)) return false;
  if (!canReadField(field, context.access)) return false;
  // A capture condition ("show incremental point when a salary scale is
  // set") applies to display too. Capture HIDDEN does not: a stored value
  // can still be displayed when the layout places it.
  const rule = context.layout.capture[key];
  if (rule?.showWhen && !allConditionsHold(rule.showWhen, context.conditionValues)) return false;
  return true;
}

export function resolveOverviewSections(context: DisplayContext): ResolvedSection[] {
  const sections: ResolvedSection[] = [];
  for (const section of context.layout.overview) {
    if (!section.enabled) continue;
    if (section.showWhen && !allConditionsHold(section.showWhen, context.conditionValues)) continue;
    const rows: ResolvedRow[] = [];
    for (const row of section.rows) {
      const cells: ResolvedCell[] = [];
      for (const cell of row.cells) {
        if (!fieldVisible(context, cell.field)) continue;
        const field = context.catalog.get(cell.field)!;
        if (!surfaceAllowed(field, "overview")) continue;
        const span = (cell.span ?? field.defaultSpan) as Span;
        if (field.kind === "widget") {
          if (!context.widgetsWithContent.has(field.key)) continue;
          cells.push({ field: field.key, label: cell.label ?? field.label, span: 4, kind: "widget", text: null, isEmpty: false, multiline: false });
          continue;
        }
        const raw = context.displayValues[field.key];
        const isEmpty = raw === null || raw === undefined || raw.trim() === "";
        const mode = cell.emptyDisplay ?? section.emptyDisplay ?? context.emptyFieldDisplay;
        const text = isEmpty ? emptyText(mode, field.emptyText) : raw!;
        if (isEmpty && text === null) continue;
        cells.push({
          field: field.key,
          label: cell.label ?? field.label,
          span,
          kind: "value",
          text,
          isEmpty,
          multiline: field.valueType === "LONG_TEXT",
        });
      }
      if (cells.length) rows.push({ cells });
    }
    // Avoid empty sections: a section of nothing but empty placeholders is
    // dropped too.
    const hasContent = rows.some((row) => row.cells.some((cell) => cell.kind === "widget" || !cell.isEmpty));
    if (!hasContent) continue;
    sections.push({
      key: section.key,
      label: section.label ?? SECTION_LABELS[section.key] ?? section.key,
      collapsed: section.collapsed === true,
      rows,
    });
  }
  return sections;
}

export function resolveQuickFacts(context: DisplayContext): ResolvedFactGroup[] {
  const groups: ResolvedFactGroup[] = [];
  for (const group of context.layout.quickFacts) {
    const facts: ResolvedFact[] = [];
    for (const entry of group.fields) {
      if (!fieldVisible(context, entry.field)) continue;
      const field = context.catalog.get(entry.field)!;
      if (!surfaceAllowed(field, "quickFacts")) continue;
      if (field.key === "employee_card") {
        facts.push({ field: field.key, label: entry.label ?? field.label, text: null, isEmpty: false });
        continue;
      }
      const raw = context.displayValues[field.key];
      const isEmpty = raw === null || raw === undefined || raw.trim() === "";
      const text = isEmpty ? emptyText(entry.emptyDisplay ?? context.emptyFieldDisplay, field.emptyText) : raw!;
      if (isEmpty && text === null) continue;
      facts.push({ field: field.key, label: entry.label ?? field.label, text, isEmpty });
    }
    if (facts.length === 0) continue;
    groups.push({ key: group.key, label: group.label ?? QUICK_FACT_GROUP_LABELS[group.key] ?? group.key, facts });
  }
  return groups;
}
