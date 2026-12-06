/**
 * Capture resolution: which fields the entry form shows for an employment
 * model, which are required, and which are read-only. The same function
 * runs in the browser (live form) and in the server action (enforcement).
 */
import { canReadField, type FieldCatalog, type ViewerAccess } from "./catalog";
import { allConditionsHold, type ConditionValues } from "./conditions";
import type { ModelLayout } from "./config-document";
import type { RecordKind } from "./standard-fields";

export type ResolvedCapture = {
  key: string;
  label: string;
  visible: boolean;
  required: boolean;
  readOnly: boolean;
  source: "standard" | "custom";
};

export function resolveCapture(input: {
  layout: ModelLayout;
  catalog: FieldCatalog;
  recordKind: RecordKind;
  values: ConditionValues;
  access: ViewerAccess;
}): Map<string, ResolvedCapture> {
  const { layout, catalog, recordKind, values, access } = input;
  const out = new Map<string, ResolvedCapture>();
  for (const field of catalog.values()) {
    if (!field.recordKinds.includes(recordKind)) continue;
    if (field.kind !== "value") continue;
    const locked = field.standard?.lockedCapture === "REQUIRED";
    const rule = layout.capture[field.key];
    let visible: boolean;
    let required: boolean;
    let readOnly = false;
    if (locked) {
      // Protected dependency: always captured and required.
      visible = true;
      required = true;
    } else if (!rule || rule.visibility === "HIDDEN") {
      visible = false;
      required = false;
    } else {
      visible = allConditionsHold(rule.showWhen, values);
      readOnly = rule.readOnly === true;
      required =
        visible &&
        !readOnly &&
        (rule.visibility === "REQUIRED" ||
          (rule.requiredWhen !== undefined && allConditionsHold(rule.requiredWhen, values)));
    }
    // Field-level permission is applied last and never widened: a user who
    // may not read a value may not capture it, and is not asked to.
    if (!canReadField(field, access)) {
      visible = locked ? visible : false;
      required = locked ? required : false;
    }
    out.set(field.key, {
      key: field.key,
      label: field.label,
      visible,
      required,
      readOnly,
      source: field.source,
    });
  }
  return out;
}

/** Custom fields to show in the form, in the order the overview places them. */
export function orderedCustomCapture(
  layout: ModelLayout,
  capture: Map<string, ResolvedCapture>,
  catalog: FieldCatalog,
): ResolvedCapture[] {
  const placed: string[] = [];
  for (const section of layout.overview) {
    for (const row of section.rows) for (const cell of row.cells) placed.push(cell.field);
  }
  const custom = [...capture.values()].filter((entry) => entry.source === "custom" && entry.visible);
  const rank = (key: string) => {
    const index = placed.indexOf(key);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return custom.sort(
    (a, b) => rank(a.key) - rank(b.key) || (catalog.get(a.key)?.label ?? "").localeCompare(catalog.get(b.key)?.label ?? ""),
  );
}
