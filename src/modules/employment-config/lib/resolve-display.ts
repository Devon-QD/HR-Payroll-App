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
  /** Download link for a FILE value (access-checked by the route). */
  href?: string;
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
  /** Download links by field key (FILE values). */
  links?: Readonly<Record<string, string>>;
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
          ...(!isEmpty && context.links?.[field.key] ? { href: context.links[field.key] } : {}),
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

/**
 * Custom fields a model captures but its overview does not place still
 * appear: in the section named by the definition's default section when the
 * layout has it, otherwise in "Additional information". A captured value is
 * never invisible on the record.
 */
export function withUnplacedCustomFields(layout: ModelLayout, catalog: FieldCatalog): ModelLayout {
  const placed = new Set(layout.overview.flatMap((section) => section.rows.flatMap((row) => row.cells.map((cell) => cell.field))));
  const unplaced = Object.entries(layout.capture)
    .filter(([key, rule]) => rule.visibility !== "HIDDEN" && !placed.has(key) && catalog.get(key)?.source === "custom")
    .map(([key]) => catalog.get(key)!);
  if (unplaced.length === 0) return layout;
  const overview = layout.overview.map((section) => ({ ...section, rows: [...section.rows] }));
  const bySection = new Map<string, typeof unplaced>();
  for (const field of unplaced) {
    const target = overview.some((section) => section.key === field.custom?.defaultSection && section.enabled)
      ? field.custom!.defaultSection
      : "additional";
    bySection.set(target, [...(bySection.get(target) ?? []), field]);
  }
  for (const [key, fields] of bySection) {
    let section = overview.find((entry) => entry.key === key);
    if (!section) {
      section = { key, enabled: true, emptyDisplay: "HIDE", rows: [] };
      overview.push(section);
    }
    let row: { cells: { field: string; span?: Span }[] } = { cells: [] };
    let used = 0;
    for (const field of fields) {
      const span = field.defaultSpan;
      if (used + span > 4 && row.cells.length) {
        section.rows.push(row);
        row = { cells: [] };
        used = 0;
      }
      row.cells.push({ field: field.key });
      used += span;
    }
    if (row.cells.length) section.rows.push(row);
  }
  return { ...layout, overview };
}

/** Number of grid columns a row needs (sum of spans, capped at 4). */
export function rowColumns(row: ResolvedRow): number {
  return Math.min(4, Math.max(1, row.cells.reduce((sum, cell) => sum + (cell.kind === "widget" ? 4 : cell.span), 0)));
}
