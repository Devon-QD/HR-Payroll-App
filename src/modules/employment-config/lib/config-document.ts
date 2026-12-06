/**
 * The employment configuration document: one versioned JSON object per
 * organisation that drives capture rules, the overview, Quick Facts, the
 * record header, register views and milestones. Pure and client-safe.
 *
 * Precedence when resolving what a user sees (highest first):
 *   1. protected system requirements (standard-fields.ts: lockedCapture,
 *      record kinds, calculation ownership)
 *   2. operating-model template (templates.ts) — only a starting point
 *   3. organisation configuration (this document, as published)
 *   4. employment-model layout (document.models[code])
 *   5. permitted register / personal view preferences
 *   6. the user's access permissions (always applied last, never widened)
 */
import { HEADER_CHIP_KEYS, isSectionKey, QUICK_FACT_GROUP_LABELS } from "./standard-fields";

export const OPERATING_MODELS = [
  { key: "PUBLIC_SERVICE", label: "Public Service", description: "Ministries, departments and public service establishments: appointments, offices, salary scales." },
  { key: "STATE_ENTERPRISE", label: "State Enterprise", description: "State-owned companies and special-purpose corporations: fixed-term contracts, allowances, gratuity." },
  { key: "STATUTORY_AUTHORITY", label: "Statutory Authority", description: "Bodies under specific legislation: a mix of appointments and contracts." },
  { key: "PRIVATE_ENTERPRISE", label: "Private Enterprise", description: "Commercial organisations: indefinite employment, probation, fixed-term contracts." },
  { key: "CUSTOM", label: "Custom Organisation", description: "Start from a neutral template and configure everything." },
] as const;

export type OperatingModel = (typeof OPERATING_MODELS)[number]["key"];

export function isOperatingModel(value: unknown): value is OperatingModel {
  return OPERATING_MODELS.some((model) => model.key === value);
}

export const IDENTIFICATION_MODES = [
  { key: "INTERNAL_ONLY", label: "Internal reference only", description: "Every record gets an ER- reference. No official contract number is captured." },
  { key: "AUTOMATIC", label: "Automatic official numbering", description: "An official number is generated from the CONTRACT sequence when HR leaves it blank (current behaviour)." },
  { key: "MANUAL", label: "Manual official numbering", description: "HR enters the official number. Nothing is generated." },
  { key: "HYBRID", label: "Hybrid", description: "Internal reference always; an official number is optional and entered by HR." },
] as const;

export type IdentificationMode = (typeof IDENTIFICATION_MODES)[number]["key"];

export function isIdentificationMode(value: unknown): value is IdentificationMode {
  return IDENTIFICATION_MODES.some((mode) => mode.key === value);
}

export const EMPTY_DISPLAYS = [
  { key: "HIDE", label: "Hide empty fields" },
  { key: "DASH", label: "Show a dash (—)" },
  { key: "NOT_RECORDED", label: "Show “Not recorded”" },
  { key: "NOT_APPLICABLE", label: "Show “Not applicable”" },
] as const;

export type EmptyDisplay = (typeof EMPTY_DISPLAYS)[number]["key"];

export function isEmptyDisplay(value: unknown): value is EmptyDisplay {
  return EMPTY_DISPLAYS.some((mode) => mode.key === value);
}

export type Visibility = "REQUIRED" | "OPTIONAL" | "HIDDEN";

export function isVisibility(value: unknown): value is Visibility {
  return value === "REQUIRED" || value === "OPTIONAL" || value === "HIDDEN";
}

export const CONDITION_OPS = [
  { key: "isSet", label: "has a value", needsValue: false },
  { key: "isNotSet", label: "is empty", needsValue: false },
  { key: "isTrue", label: "is yes", needsValue: false },
  { key: "isFalse", label: "is no", needsValue: false },
  { key: "equals", label: "equals", needsValue: true },
  { key: "notEquals", label: "does not equal", needsValue: true },
  { key: "in", label: "is one of", needsValue: true },
] as const;

export type ConditionOp = (typeof CONDITION_OPS)[number]["key"];

export function isConditionOp(value: unknown): value is ConditionOp {
  return CONDITION_OPS.some((op) => op.key === value);
}

/** References a stable field key, never a label. All conditions must hold. */
export type Condition = { field: string; op: ConditionOp; value?: string | string[] };

export type CaptureRule = {
  visibility: Visibility;
  readOnly?: boolean;
  /** Field is captured only when every condition holds. */
  showWhen?: Condition[];
  /** OPTIONAL becomes REQUIRED when every condition holds. */
  requiredWhen?: Condition[];
};

export type Span = 1 | 2 | 3 | 4;

export type LayoutCell = { field: string; span?: Span; emptyDisplay?: EmptyDisplay; label?: string };
export type LayoutRow = { cells: LayoutCell[] };

export type OverviewSection = {
  key: string;
  label?: string;
  enabled: boolean;
  collapsed?: boolean;
  emptyDisplay?: EmptyDisplay;
  showWhen?: Condition[];
  rows: LayoutRow[];
};

export type QuickFactEntry = { field: string; emptyDisplay?: EmptyDisplay; label?: string };
export type QuickFactGroup = { key: string; label?: string; fields: QuickFactEntry[] };

export type HeaderConfig = {
  /** Field shown as the band title. */
  titleField: "job_title" | "position" | "employment_model";
  chips: string[];
};

export type ModelLayout = {
  enabled: boolean;
  capture: Record<string, CaptureRule>;
  overview: OverviewSection[];
  quickFacts: QuickFactGroup[];
  header: HeaderConfig;
};

export type ColumnWidth = "narrow" | "normal" | "wide";

export type RegisterColumn = { field: string; label?: string; width?: ColumnWidth };

export type RegisterView = {
  id: string;
  name: string;
  columns: RegisterColumn[];
  sort?: { field: string; order: "asc" | "desc" };
  /** Empty = every enabled model. */
  modelCodes: string[];
  /** Also list active acting / concurrent appointments (never in the classic view). */
  includeConcurrent?: boolean;
};

export const MILESTONE_KINDS = [
  { key: "CONTRACT_EXPIRY", label: "Contract expiration" },
  { key: "RENEWAL_REVIEW", label: "Contract renewal review" },
  { key: "PROBATION_END", label: "Probation period ends" },
  { key: "TEMPORARY_EXPIRY", label: "Temporary appointment expiration" },
  { key: "ACTING_EXPIRY", label: "Acting appointment expiration" },
  { key: "SALARY_INCREMENT", label: "Salary increment" },
  { key: "RETIREMENT", label: "Scheduled retirement" },
] as const;

export type MilestoneKind = (typeof MILESTONE_KINDS)[number]["key"];

export function isMilestoneKind(value: unknown): value is MilestoneKind {
  return MILESTONE_KINDS.some((kind) => kind.key === value);
}

export type MilestoneSettings = {
  terminology: "NEARING_END" | "NEXT_MILESTONE";
  dueSoonDays: number;
  /** Renewal review is raised this many days before expiry. */
  renewalReviewDays: number;
  /** Enabled kinds in priority order (first wins on the same date). */
  kinds: MilestoneKind[];
};

export const REGISTER_SUMMARIES = [
  { key: "GRATUITY_EXPOSURE", label: "Estimated net gratuity exposure" },
  { key: "MILESTONES", label: "Upcoming milestones" },
  { key: "ACTIVE_RECORDS", label: "Active records and outstanding actions" },
] as const;

export type RegisterSummary = (typeof REGISTER_SUMMARIES)[number]["key"];

export type EmploymentConfigDocument = {
  schemaVersion: 1;
  operatingModel: OperatingModel;
  defaultModelCode: string;
  identification: { mode: IdentificationMode };
  emptyFieldDisplay: EmptyDisplay;
  milestones: MilestoneSettings;
  /** Label overrides for standard fields (custom labels live on the definition). */
  fieldLabels: Record<string, string>;
  models: Record<string, ModelLayout>;
  register: {
    views: RegisterView[];
    defaultViewId: string;
    allowPersonalViews: boolean;
    summary: RegisterSummary;
  };
  /** Custom field definitions as published (reproduces historical documents). */
  fieldSnapshot?: Array<{ key: string; label: string; fieldType: string; options?: unknown }>;
};

// ---------------------------------------------------------------------------
// Parsing (stored JSON is untrusted: always normalise, never cast)
// ---------------------------------------------------------------------------

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown, max = 120): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function asSpan(value: unknown): Span | undefined {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : undefined;
}

export function parseConditions(value: unknown): Condition[] | undefined {
  const out: Condition[] = [];
  for (const entry of asArray(value)) {
    const source = asObject(entry);
    const field = asString(source.field, 64);
    if (!field || !isConditionOp(source.op)) continue;
    const condition: Condition = { field, op: source.op };
    if (Array.isArray(source.value)) {
      condition.value = source.value.map((item) => String(item)).slice(0, 50);
    } else if (source.value !== undefined && source.value !== null) {
      condition.value = String(source.value).slice(0, 200);
    }
    out.push(condition);
  }
  return out.length ? out : undefined;
}

function parseCapture(value: unknown): Record<string, CaptureRule> {
  const out: Record<string, CaptureRule> = {};
  for (const [field, raw] of Object.entries(asObject(value))) {
    const source = asObject(raw);
    if (!isVisibility(source.visibility)) continue;
    const rule: CaptureRule = { visibility: source.visibility };
    if (source.readOnly === true) rule.readOnly = true;
    const showWhen = parseConditions(source.showWhen);
    const requiredWhen = parseConditions(source.requiredWhen);
    if (showWhen) rule.showWhen = showWhen;
    if (requiredWhen) rule.requiredWhen = requiredWhen;
    out[field] = rule;
  }
  return out;
}

function parseCells(value: unknown): LayoutCell[] {
  const cells: LayoutCell[] = [];
  for (const entry of asArray(value)) {
    const source = asObject(entry);
    const field = asString(source.field, 64);
    if (!field) continue;
    const cell: LayoutCell = { field };
    const span = asSpan(source.span);
    if (span) cell.span = span;
    if (isEmptyDisplay(source.emptyDisplay)) cell.emptyDisplay = source.emptyDisplay;
    const label = asString(source.label);
    if (label) cell.label = label;
    cells.push(cell);
  }
  return cells;
}

function parseOverview(value: unknown): OverviewSection[] {
  const sections: OverviewSection[] = [];
  const seen = new Set<string>();
  for (const entry of asArray(value)) {
    const source = asObject(entry);
    const key = asString(source.key, 40);
    if (!key || seen.has(key) || !isSectionKey(key)) continue;
    seen.add(key);
    const section: OverviewSection = {
      key,
      enabled: source.enabled !== false,
      rows: asArray(source.rows)
        .map((row) => ({ cells: parseCells(asObject(row).cells) }))
        .filter((row) => row.cells.length > 0),
    };
    const label = asString(source.label);
    if (label) section.label = label;
    if (source.collapsed === true) section.collapsed = true;
    if (isEmptyDisplay(source.emptyDisplay)) section.emptyDisplay = source.emptyDisplay;
    const showWhen = parseConditions(source.showWhen);
    if (showWhen) section.showWhen = showWhen;
    sections.push(section);
  }
  return sections;
}

function parseQuickFacts(value: unknown): QuickFactGroup[] {
  const groups: QuickFactGroup[] = [];
  const seen = new Set<string>();
  for (const entry of asArray(value)) {
    const source = asObject(entry);
    const key = asString(source.key, 40);
    if (!key || seen.has(key) || !(key in QUICK_FACT_GROUP_LABELS)) continue;
    seen.add(key);
    const fields: QuickFactEntry[] = [];
    for (const item of asArray(source.fields)) {
      const fieldSource = typeof item === "string" ? { field: item } : asObject(item);
      const field = asString(fieldSource.field, 64);
      if (!field) continue;
      const fact: QuickFactEntry = { field };
      if (isEmptyDisplay(fieldSource.emptyDisplay)) fact.emptyDisplay = fieldSource.emptyDisplay;
      const label = asString(fieldSource.label);
      if (label) fact.label = label;
      fields.push(fact);
    }
    const group: QuickFactGroup = { key, fields };
    const label = asString(source.label);
    if (label) group.label = label;
    groups.push(group);
  }
  return groups;
}

function parseHeader(value: unknown): HeaderConfig {
  const source = asObject(value);
  const titleField =
    source.titleField === "position" || source.titleField === "employment_model"
      ? source.titleField
      : "job_title";
  const chips = asArray(source.chips)
    .map((chip) => String(chip))
    .filter((chip, index, all) => HEADER_CHIP_KEYS.has(chip) && all.indexOf(chip) === index);
  return { titleField, chips };
}

function parseModelLayout(value: unknown): ModelLayout {
  const source = asObject(value);
  return {
    enabled: source.enabled !== false,
    capture: parseCapture(source.capture),
    overview: parseOverview(source.overview),
    quickFacts: parseQuickFacts(source.quickFacts),
    header: parseHeader(source.header),
  };
}

export function parseRegisterView(value: unknown): RegisterView | null {
  const source = asObject(value);
  const id = asString(source.id, 40);
  const name = asString(source.name, 80);
  if (!id || !name) return null;
  const columns: RegisterColumn[] = [];
  for (const entry of asArray(source.columns)) {
    const column = asObject(entry);
    const field = asString(column.field, 64);
    if (!field || columns.some((existing) => existing.field === field)) continue;
    const parsed: RegisterColumn = { field };
    const label = asString(column.label, 60);
    if (label) parsed.label = label;
    if (column.width === "narrow" || column.width === "wide" || column.width === "normal") {
      parsed.width = column.width;
    }
    columns.push(parsed);
  }
  if (columns.length === 0) return null;
  const view: RegisterView = {
    id,
    name,
    columns: columns.slice(0, 12),
    modelCodes: asArray(source.modelCodes).map((code) => String(code)).slice(0, 40),
  };
  if (source.includeConcurrent === true) view.includeConcurrent = true;
  const sort = asObject(source.sort);
  const sortField = asString(sort.field, 64);
  if (sortField) view.sort = { field: sortField, order: sort.order === "desc" ? "desc" : "asc" };
  return view;
}

function parseMilestones(value: unknown, fallback: MilestoneSettings): MilestoneSettings {
  const source = asObject(value);
  const kinds = asArray(source.kinds).filter(isMilestoneKind);
  const dueSoon = Number(source.dueSoonDays);
  const renewal = Number(source.renewalReviewDays);
  return {
    terminology: source.terminology === "NEXT_MILESTONE" ? "NEXT_MILESTONE" : source.terminology === "NEARING_END" ? "NEARING_END" : fallback.terminology,
    dueSoonDays: Number.isInteger(dueSoon) && dueSoon >= 1 && dueSoon <= 365 ? dueSoon : fallback.dueSoonDays,
    renewalReviewDays: Number.isInteger(renewal) && renewal >= 1 && renewal <= 730 ? renewal : fallback.renewalReviewDays,
    kinds: kinds.length ? [...new Set(kinds)] : fallback.kinds,
  };
}

/**
 * Normalises stored or submitted JSON into a well-formed document. Unknown
 * keys are dropped; missing parts come from `fallback` (a template).
 */
export function parseConfigDocument(
  raw: unknown,
  fallback: EmploymentConfigDocument,
): EmploymentConfigDocument {
  const source = asObject(raw);
  const modelsSource = asObject(source.models);
  const models: Record<string, ModelLayout> = {};
  const modelKeys = Object.keys(modelsSource).length ? Object.keys(modelsSource) : Object.keys(fallback.models);
  for (const code of modelKeys) {
    models[code] = modelsSource[code] !== undefined
      ? parseModelLayout(modelsSource[code])
      : structuredClone(fallback.models[code]);
  }
  const registerSource = asObject(source.register);
  const views = asArray(registerSource.views)
    .map(parseRegisterView)
    .filter((view): view is RegisterView => view !== null);
  const register = views.length
    ? {
        views,
        defaultViewId:
          asString(registerSource.defaultViewId, 40) && views.some((view) => view.id === registerSource.defaultViewId)
            ? String(registerSource.defaultViewId)
            : views[0].id,
        allowPersonalViews: registerSource.allowPersonalViews !== false,
        summary: REGISTER_SUMMARIES.some((summary) => summary.key === registerSource.summary)
          ? (registerSource.summary as RegisterSummary)
          : fallback.register.summary,
      }
    : structuredClone(fallback.register);
  const fieldLabels: Record<string, string> = {};
  for (const [key, label] of Object.entries(asObject(source.fieldLabels))) {
    const text = asString(label);
    if (text) fieldLabels[key] = text;
  }
  const document: EmploymentConfigDocument = {
    schemaVersion: 1,
    operatingModel: isOperatingModel(source.operatingModel) ? source.operatingModel : fallback.operatingModel,
    defaultModelCode: asString(source.defaultModelCode, 40) ?? fallback.defaultModelCode,
    identification: {
      mode: isIdentificationMode(asObject(source.identification).mode)
        ? (asObject(source.identification).mode as IdentificationMode)
        : fallback.identification.mode,
    },
    emptyFieldDisplay: isEmptyDisplay(source.emptyFieldDisplay) ? source.emptyFieldDisplay : fallback.emptyFieldDisplay,
    milestones: parseMilestones(source.milestones, fallback.milestones),
    fieldLabels,
    models,
    register,
  };
  if (Array.isArray(source.fieldSnapshot)) {
    document.fieldSnapshot = source.fieldSnapshot
      .map((entry) => asObject(entry))
      .filter((entry) => typeof entry.key === "string")
      .map((entry) => ({
        key: String(entry.key),
        label: String(entry.label ?? entry.key),
        fieldType: String(entry.fieldType ?? "TEXT"),
        options: entry.options,
      }));
  }
  return document;
}

/** Every field key the layout of one model places on a surface. */
export function fieldsOnOverview(layout: ModelLayout): string[] {
  return layout.overview.flatMap((section) => section.rows.flatMap((row) => row.cells.map((cell) => cell.field)));
}

export function fieldsInQuickFacts(layout: ModelLayout): string[] {
  return layout.quickFacts.flatMap((group) => group.fields.map((entry) => entry.field));
}

export function sectionForField(layout: ModelLayout, field: string): string | null {
  for (const section of layout.overview) {
    if (section.rows.some((row) => row.cells.some((cell) => cell.field === field))) return section.key;
  }
  return null;
}
