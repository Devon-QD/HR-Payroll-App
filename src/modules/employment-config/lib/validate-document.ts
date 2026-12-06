/**
 * Publish-time validation and change classification for the configuration
 * document. Errors block publishing; warnings are shown for review.
 */
import { type FieldCatalog, surfaceAllowed } from "./catalog";
import {
  CONDITION_OPS,
  type Condition,
  type EmploymentConfigDocument,
  type ModelLayout,
} from "./config-document";
import { isKnownRegisterColumn } from "./register-columns";
import type { RecordKind } from "./standard-fields";

export type ModelInfo = {
  code: string;
  name: string;
  recordKind: RecordKind;
  isActive: boolean;
};

export type ValidationIssue = { level: "error" | "warning"; message: string };

export const MAX_QUICK_FACTS = 18;
export const LONG_QUICK_FACTS = 12;

function checkConditions(
  issues: ValidationIssue[],
  where: string,
  self: string | null,
  conditions: readonly Condition[] | undefined,
  catalog: FieldCatalog,
) {
  for (const condition of conditions ?? []) {
    if (!catalog.has(condition.field)) {
      issues.push({ level: "error", message: `${where}: condition refers to an unknown field “${condition.field}”.` });
    } else if (condition.field === self) {
      issues.push({ level: "error", message: `${where}: a field cannot depend on itself.` });
    }
    const op = CONDITION_OPS.find((entry) => entry.key === condition.op);
    if (op?.needsValue && (condition.value === undefined || (Array.isArray(condition.value) && condition.value.length === 0))) {
      issues.push({ level: "error", message: `${where}: condition “${op.label}” needs a value.` });
    }
  }
}

function validateLayout(
  issues: ValidationIssue[],
  model: ModelInfo,
  layout: ModelLayout,
  catalog: FieldCatalog,
) {
  const name = model.name;
  for (const [key, rule] of Object.entries(layout.capture)) {
    const field = catalog.get(key);
    if (!field) {
      issues.push({ level: "warning", message: `${name}: capture rule for “${key}”, which no longer exists, is ignored.` });
      continue;
    }
    if (!field.recordKinds.includes(model.recordKind) || field.kind !== "value") {
      issues.push({ level: "error", message: `${name}: “${field.label}” cannot be captured for this kind of record.` });
      continue;
    }
    if (field.standard?.lockedCapture === "REQUIRED" && rule.visibility !== "REQUIRED") {
      issues.push({
        level: "error",
        message: `${name}: “${field.label}” is a protected system field and must stay required.`,
      });
    }
    checkConditions(issues, `${name} · ${field.label}`, key, rule.showWhen, catalog);
    checkConditions(issues, `${name} · ${field.label}`, key, rule.requiredWhen, catalog);
    if (rule.readOnly && rule.visibility === "REQUIRED") {
      issues.push({ level: "error", message: `${name}: “${field.label}” cannot be both required and read-only.` });
    }
  }

  const placed = new Set<string>();
  for (const section of layout.overview) {
    checkConditions(issues, `${name} · ${section.label ?? section.key} section`, null, section.showWhen, catalog);
    section.rows.forEach((row, rowIndex) => {
      if (row.cells.length > 4) {
        issues.push({ level: "error", message: `${name}: row ${rowIndex + 1} of “${section.label ?? section.key}” has more than four fields.` });
      }
      const span = row.cells.reduce((total, cell) => total + (cell.span ?? catalog.get(cell.field)?.defaultSpan ?? 1), 0);
      if (span > 4) {
        issues.push({ level: "error", message: `${name}: row ${rowIndex + 1} of “${section.label ?? section.key}” is wider than four columns.` });
      }
      for (const cell of row.cells) {
        const field = catalog.get(cell.field);
        if (!field) {
          issues.push({ level: "warning", message: `${name}: overview field “${cell.field}” no longer exists and is skipped.` });
          continue;
        }
        if (!field.recordKinds.includes(model.recordKind)) {
          issues.push({ level: "error", message: `${name}: “${field.label}” does not apply to this kind of record.` });
        }
        if (placed.has(cell.field)) {
          issues.push({ level: "error", message: `${name}: “${field.label}” appears more than once in the overview.` });
        }
        placed.add(cell.field);
      }
    });
  }

  const facts = new Set<string>();
  for (const group of layout.quickFacts) {
    for (const entry of group.fields) {
      const field = catalog.get(entry.field);
      if (!field) {
        issues.push({ level: "warning", message: `${name}: Quick Facts field “${entry.field}” no longer exists and is skipped.` });
        continue;
      }
      if (!surfaceAllowed(field, "quickFacts") || !field.recordKinds.includes(model.recordKind)) {
        issues.push({ level: "error", message: `${name}: “${field.label}” cannot appear in Quick Facts.` });
      }
      if (facts.has(entry.field)) {
        issues.push({ level: "error", message: `${name}: “${field.label}” appears twice in Quick Facts.` });
      }
      facts.add(entry.field);
    }
  }
  if (facts.size > MAX_QUICK_FACTS) {
    issues.push({ level: "error", message: `${name}: Quick Facts holds ${facts.size} fields; the limit is ${MAX_QUICK_FACTS}.` });
  } else if (facts.size > LONG_QUICK_FACTS) {
    issues.push({ level: "warning", message: `${name}: Quick Facts holds ${facts.size} fields; consider moving some to the overview.` });
  }

  // Captured but never shown: allowed (the value stays stored and editable),
  // but worth a note.
  for (const [key, rule] of Object.entries(layout.capture)) {
    if (rule.visibility === "HIDDEN") continue;
    const field = catalog.get(key);
    if (field?.source === "custom" && !placed.has(key) && !facts.has(key)) {
      issues.push({ level: "warning", message: `${name}: “${field.label}” is captured but not displayed in the overview or Quick Facts.` });
    }
  }
}

export function validateConfigDocument(
  document: EmploymentConfigDocument,
  models: readonly ModelInfo[],
  catalog: FieldCatalog,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byCode = new Map(models.map((model) => [model.code, model]));
  const defaultModel = byCode.get(document.defaultModelCode);
  if (!defaultModel || !defaultModel.isActive || document.models[defaultModel.code]?.enabled === false) {
    issues.push({ level: "error", message: "The default employment model must exist and be enabled." });
  } else if (defaultModel.recordKind !== "CONTRACT") {
    issues.push({ level: "error", message: "The default employment model must be a contract-backed model, not an acting/concurrent one." });
  }
  const enabledContractModels = models.filter(
    (model) => model.isActive && model.recordKind === "CONTRACT" && document.models[model.code]?.enabled !== false,
  );
  if (enabledContractModels.length === 0) {
    issues.push({ level: "error", message: "At least one contract-backed employment model must be enabled." });
  }
  for (const model of models) {
    const layout = document.models[model.code];
    if (!layout || !model.isActive) continue;
    validateLayout(issues, model, layout, catalog);
  }
  const viewIds = new Set<string>();
  for (const view of document.register.views) {
    if (viewIds.has(view.id)) issues.push({ level: "error", message: `Register view id “${view.id}” is used twice.` });
    viewIds.add(view.id);
    for (const column of view.columns) {
      if (!isKnownRegisterColumn(column.field, catalog)) {
        issues.push({ level: "warning", message: `Register view “${view.name}”: column “${column.field}” is not available and is skipped.` });
      }
    }
    for (const code of view.modelCodes) {
      if (!byCode.has(code)) issues.push({ level: "warning", message: `Register view “${view.name}”: unknown employment model “${code}”.` });
    }
  }
  if (!viewIds.has(document.register.defaultViewId)) {
    issues.push({ level: "error", message: "The default register view does not exist." });
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Change classification
// ---------------------------------------------------------------------------

export type ChangeEntry = { kind: "BEHAVIOUR" | "PRESENTATION"; text: string; modelCode?: string; field?: string };

const json = (value: unknown) => JSON.stringify(value ?? null);

/**
 * Compares two documents. BEHAVIOUR changes affect what is required,
 * classification, numbering or which models exist; everything else is
 * PRESENTATION (labels, layout, columns, empty display). No change rewrites
 * stored employment data either way.
 */
export function classifyChanges(
  previous: EmploymentConfigDocument,
  next: EmploymentConfigDocument,
  labelOf: (key: string) => string = (key) => key,
): { changeClass: "BEHAVIOUR" | "PRESENTATION" | "NONE"; changes: ChangeEntry[] } {
  const changes: ChangeEntry[] = [];
  const add = (kind: ChangeEntry["kind"], text: string, extra: Partial<ChangeEntry> = {}) =>
    changes.push({ kind, text, ...extra });

  if (previous.operatingModel !== next.operatingModel) {
    add("BEHAVIOUR", `Operating model: ${previous.operatingModel} → ${next.operatingModel} (existing records keep their employment model).`);
  }
  if (previous.defaultModelCode !== next.defaultModelCode) {
    add("BEHAVIOUR", `Default employment model for new records: ${previous.defaultModelCode} → ${next.defaultModelCode}.`);
  }
  if (previous.identification.mode !== next.identification.mode) {
    add("BEHAVIOUR", `Identification: ${previous.identification.mode} → ${next.identification.mode} (existing numbers are kept).`);
  }
  if (previous.emptyFieldDisplay !== next.emptyFieldDisplay) {
    add("PRESENTATION", `Empty field display: ${previous.emptyFieldDisplay} → ${next.emptyFieldDisplay}.`);
  }
  if (json(previous.milestones) !== json(next.milestones)) add("PRESENTATION", "Milestone settings changed.");
  if (json(previous.fieldLabels) !== json(next.fieldLabels)) add("PRESENTATION", "Standard field labels changed.");
  if (json(previous.register) !== json(next.register)) add("PRESENTATION", "Register views changed.");

  const codes = new Set([...Object.keys(previous.models), ...Object.keys(next.models)]);
  for (const code of codes) {
    const before = previous.models[code];
    const after = next.models[code];
    if (!before || !after) {
      add("BEHAVIOUR", `${code}: layout ${before ? "removed" : "added"}.`, { modelCode: code });
      continue;
    }
    if (before.enabled !== after.enabled) {
      add("BEHAVIOUR", `${code}: ${after.enabled ? "enabled" : "disabled"} for new records.`, { modelCode: code });
    }
    const keys = new Set([...Object.keys(before.capture), ...Object.keys(after.capture)]);
    for (const key of keys) {
      const a = before.capture[key] ?? { visibility: "HIDDEN" as const };
      const b = after.capture[key] ?? { visibility: "HIDDEN" as const };
      if (json(a) === json(b)) continue;
      const requiredChanged =
        (a.visibility === "REQUIRED") !== (b.visibility === "REQUIRED") ||
        json(a.requiredWhen) !== json(b.requiredWhen) ||
        Boolean(a.readOnly) !== Boolean(b.readOnly) ||
        json(a.showWhen) !== json(b.showWhen);
      add(
        requiredChanged ? "BEHAVIOUR" : "PRESENTATION",
        `${code} · ${labelOf(key)}: capture ${a.visibility.toLowerCase()} → ${b.visibility.toLowerCase()}${
          json(a.showWhen) !== json(b.showWhen) || json(a.requiredWhen) !== json(b.requiredWhen) ? " (conditions changed)" : ""
        }.`,
        { modelCode: code, field: key },
      );
    }
    if (json(before.overview) !== json(after.overview)) add("PRESENTATION", `${code}: overview layout changed.`, { modelCode: code });
    if (json(before.quickFacts) !== json(after.quickFacts)) add("PRESENTATION", `${code}: Quick Facts changed.`, { modelCode: code });
    if (json(before.header) !== json(after.header)) add("PRESENTATION", `${code}: header changed.`, { modelCode: code });
  }

  const changeClass = changes.some((change) => change.kind === "BEHAVIOUR")
    ? "BEHAVIOUR"
    : changes.length
      ? "PRESENTATION"
      : "NONE";
  return { changeClass, changes };
}

/** Fields that become required (or newly required under a condition). */
export function newlyRequiredFields(
  previous: EmploymentConfigDocument,
  next: EmploymentConfigDocument,
): Array<{ modelCode: string; field: string }> {
  const out: Array<{ modelCode: string; field: string }> = [];
  for (const [code, layout] of Object.entries(next.models)) {
    for (const [key, rule] of Object.entries(layout.capture)) {
      const before = previous.models[code]?.capture[key];
      const nowRequired = rule.visibility === "REQUIRED" || Boolean(rule.requiredWhen);
      const wasRequired = before?.visibility === "REQUIRED" || Boolean(before?.requiredWhen);
      if (nowRequired && !wasRequired) out.push({ modelCode: code, field: key });
    }
  }
  return out;
}
