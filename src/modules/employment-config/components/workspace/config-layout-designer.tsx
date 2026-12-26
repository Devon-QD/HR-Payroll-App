"use client";

import { useMemo, useState, type DragEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, GripVertical, Lock, Monitor, Smartphone, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import {
  EmploymentOverviewSections,
  EmploymentQuickFacts,
} from "@/src/modules/employment-config/components/employment-overview";
import type { WorkspaceModel } from "@/src/modules/employment-config/data/get-config-workspace";
import { type CatalogField, canReadField, surfaceAllowed, type ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import {
  CONDITION_OPS,
  type Condition,
  type ConditionOp,
  EMPTY_DISPLAYS,
  type EmploymentConfigDocument,
  type EmptyDisplay,
  type ModelLayout,
  type Span,
  type Visibility,
} from "@/src/modules/employment-config/lib/config-document";
import { resolveOverviewSections, resolveQuickFacts } from "@/src/modules/employment-config/lib/resolve-display";
import { sampleDisplayContext } from "@/src/modules/employment-config/lib/sample-record";
import {
  HEADER_CHIPS,
  QUICK_FACT_GROUPS,
  QUICK_FACT_GROUP_LABELS,
  SECTION_CATALOGUE,
  SECTION_LABELS,
} from "@/src/modules/employment-config/lib/standard-fields";
import { fallbackLayout } from "@/src/modules/employment-config/lib/templates";
import { MAX_QUICK_FACTS } from "@/src/modules/employment-config/lib/validate-document";
import { type EditorProps, moveItem } from "./config-workspace";
import { SMALL_SELECT_CLASS, SELECT_CLASS } from "./use-config-action";

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function useModelChoice(editor: EditorProps) {
  const models = editor.workspace.models.filter((model) => model.isActive || editor.doc.models[model.code]);
  const [code, setCode] = useState(models.find((model) => model.code === editor.doc.defaultModelCode)?.code ?? models[0]?.code ?? "");
  const model = models.find((entry) => entry.code === code) ?? models[0];
  return { models, model, code: model?.code ?? "", setCode };
}

function ModelPicker({ models, code, setCode, id }: { models: WorkspaceModel[]; code: string; setCode: (code: string) => void; id: string }) {
  return (
    <div className="max-w-xs">
      <FieldLabel htmlFor={id}>Employment model</FieldLabel>
      <select id={id} className={cn(SELECT_CLASS, "mt-2")} value={code} onChange={(event) => setCode(event.target.value)}>
        {models.map((model) => (
          <option key={model.code} value={model.code}>
            {model.name}
            {model.recordKind === "CONCURRENT" ? " (acting)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Mutates the model's layout in the draft, creating it from the fallback when absent. */
function withLayout(update: EditorProps["update"], model: WorkspaceModel, mutate: (layout: ModelLayout, doc: EmploymentConfigDocument) => void) {
  update((draft) => {
    if (!draft.models[model.code]) draft.models[model.code] = { ...fallbackLayout(model.recordKind), enabled: false };
    mutate(draft.models[model.code], draft);
  });
}

function fieldsFor(catalog: EditorProps["catalog"], model: WorkspaceModel): CatalogField[] {
  return [...catalog.values()].filter((field) => field.recordKinds.includes(model.recordKind));
}

function placedFields(layout: ModelLayout): Set<string> {
  return new Set(layout.overview.flatMap((section) => section.rows.flatMap((row) => row.cells.map((cell) => cell.field))));
}

function quickFactFields(layout: ModelLayout): Set<string> {
  return new Set(layout.quickFacts.flatMap((group) => group.fields.map((entry) => entry.field)));
}

function rowWidth(row: ModelLayout["overview"][number]["rows"][number], catalog: EditorProps["catalog"]): number {
  return row.cells.reduce((sum, cell) => sum + (cell.span ?? catalog.get(cell.field)?.defaultSpan ?? 1), 0);
}

/** Adds a field to the overview: its default section when present, else Additional information. */
function addToOverview(layout: ModelLayout, field: CatalogField, catalog: EditorProps["catalog"]) {
  const preferred = field.custom?.defaultSection;
  let section = layout.overview.find((entry) => entry.key === preferred) ?? layout.overview.find((entry) => entry.key === "additional");
  if (!section) {
    section = { key: "additional", enabled: true, rows: [] };
    layout.overview.push(section);
  }
  const span = field.kind === "widget" ? 4 : field.defaultSpan;
  const last = section.rows.at(-1);
  if (last && rowWidth(last, catalog) + span <= 4 && last.cells.length < 4 && !last.cells.some((cell) => catalog.get(cell.field)?.kind === "widget")) {
    last.cells.push({ field: field.key });
  } else {
    section.rows.push({ cells: [{ field: field.key, ...(field.kind === "widget" ? { span: 4 as Span } : {}) }] });
  }
}

function removeFromOverview(layout: ModelLayout, key: string) {
  for (const section of layout.overview) {
    for (const row of section.rows) row.cells = row.cells.filter((cell) => cell.field !== key);
    section.rows = section.rows.filter((row) => row.cells.length > 0);
  }
}

function ConditionEditor({
  conditions,
  fields,
  onChange,
  disabled,
  idPrefix,
}: {
  conditions: Condition[] | undefined;
  fields: CatalogField[];
  onChange: (next: Condition[] | undefined) => void;
  disabled: boolean;
  idPrefix: string;
}) {
  const first = conditions?.[0];
  const extra = (conditions?.length ?? 0) - 1;
  const op = CONDITION_OPS.find((entry) => entry.key === first?.op);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <select
        aria-label="Condition field"
        id={`${idPrefix}-field`}
        className={SMALL_SELECT_CLASS}
        value={first?.field ?? ""}
        disabled={disabled}
        onChange={(event) =>
          onChange(event.target.value ? [{ field: event.target.value, op: first?.op ?? "isSet", value: first?.value }, ...(conditions?.slice(1) ?? [])] : undefined)
        }
      >
        <option value="">Always</option>
        {fields
          .filter((field) => field.kind === "value")
          .map((field) => (
            <option key={field.key} value={field.key}>
              when {field.label}
            </option>
          ))}
      </select>
      {first ? (
        <>
          <select
            aria-label="Condition"
            className={SMALL_SELECT_CLASS}
            value={first.op}
            disabled={disabled}
            onChange={(event) => onChange([{ ...first, op: event.target.value as ConditionOp }, ...(conditions?.slice(1) ?? [])])}
          >
            {CONDITION_OPS.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </select>
          {op?.needsValue ? (
            <Input
              aria-label="Condition value"
              className="h-8 w-32 text-xs"
              value={Array.isArray(first.value) ? first.value.join(",") : (first.value ?? "")}
              disabled={disabled}
              onChange={(event) =>
                onChange([
                  {
                    ...first,
                    value: first.op === "in" ? event.target.value.split(",").map((value) => value.trim()).filter(Boolean) : event.target.value,
                  },
                  ...(conditions?.slice(1) ?? []),
                ])
              }
            />
          ) : null}
          {extra > 0 ? <span className="text-xs text-muted-foreground">+{extra} more</span> : null}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Display configuration matrix
// ---------------------------------------------------------------------------

export function ConfigDisplayPanel(editor: EditorProps) {
  const { doc, update, catalog, canManage } = editor;
  const choice = useModelChoice(editor);
  const model = choice.model;
  if (!model) return <p className="text-sm text-muted-foreground">No employment models.</p>;
  const layout = doc.models[model.code] ?? fallbackLayout(model.recordKind);
  const fields = fieldsFor(catalog, model);
  const onOverview = placedFields(layout);
  const inFacts = quickFactFields(layout);
  const defaultView = doc.register.views.find((view) => view.id === doc.register.defaultViewId);
  const inRegister = new Set(defaultView?.columns.map((column) => column.field) ?? []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ModelPicker {...choice} id="matrix-model" />
        <p className="max-w-xl text-xs text-muted-foreground">
          One row per field. Capture controls the entry form (enforced on the server too); the other columns place the
          field on each surface. Hiding a field never deletes stored values. Register applies to the organisation&apos;s
          default view{defaultView ? ` (“${defaultView.name}”)` : ""}.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="phone-cards w-full min-w-[920px] text-sm">
          <caption className="sr-only">Display configuration for {model.name}</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Field</th>
              <th className="py-2 pr-3 font-medium">Capture</th>
              <th className="py-2 pr-3 font-medium">Read-only</th>
              <th className="py-2 pr-3 font-medium">Shown when</th>
              <th className="py-2 pr-3 font-medium">Overview</th>
              <th className="py-2 pr-3 font-medium">Quick Facts</th>
              <th className="py-2 font-medium">Register</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => {
              const rule = layout.capture[field.key];
              const capturable = field.kind === "value" && surfaceAllowed(field, "capture");
              const locked = field.standard?.lockedCapture === "REQUIRED";
              const visibility: Visibility = locked ? "REQUIRED" : (rule?.visibility ?? "HIDDEN");
              return (
                <tr key={field.key} className="border-b border-border/60 align-middle">
                  <td className="py-2 pr-3">
                    <span className="font-medium">{field.label}</span>
                    <span className="block font-mono text-[0.6875rem] text-muted-foreground">
                      {field.key}
                      {field.access !== "ALL" ? ` · ${field.access === "REMUNERATION" ? "remuneration" : "HR only"}` : ""}
                    </span>
                  </td>
                  <td data-label="Capture" className="py-2 pr-3">
                    {locked ? (
                      <span className="flex items-center gap-1 text-xs">
                        <Lock className="size-3" aria-hidden /> Required (protected)
                      </span>
                    ) : capturable ? (
                      <select
                        aria-label={`Capture ${field.label}`}
                        className={SMALL_SELECT_CLASS}
                        value={visibility}
                        disabled={!canManage}
                        onChange={(event) =>
                          withLayout(update, model, (draftLayout) => {
                            const next = event.target.value as Visibility;
                            draftLayout.capture[field.key] = { ...(draftLayout.capture[field.key] ?? {}), visibility: next };
                            if (next === "REQUIRED") delete draftLayout.capture[field.key].readOnly;
                          })
                        }
                      >
                        <option value="REQUIRED">Required</option>
                        <option value="OPTIONAL">Optional</option>
                        <option value="HIDDEN">Not captured</option>
                      </select>
                    ) : (
                      <span className="text-xs text-muted-foreground">{field.kind === "widget" ? "Component" : "Calculated"}</span>
                    )}
                  </td>
                  <td data-label="Read-only" className="py-2 pr-3">
                    {capturable && !locked && visibility === "OPTIONAL" ? (
                      <input
                        type="checkbox"
                        aria-label={`${field.label} read-only on the form`}
                        className="size-4"
                        checked={isLockedOnForm(rule)}
                        disabled={!canManage}
                        onChange={(event) => setLockedOnForm(update, model, field.key, event.target.checked)}
                      />
                    ) : null}
                  </td>
                  <td data-label="Shown when" className="py-2 pr-3">
                    {capturable && !locked && visibility !== "HIDDEN" ? (
                      <ConditionEditor
                        idPrefix={`cond-${field.key}`}
                        conditions={rule?.showWhen}
                        fields={fields.filter((entry) => entry.key !== field.key)}
                        disabled={!canManage}
                        onChange={(next) =>
                          withLayout(update, model, (draftLayout) => {
                            draftLayout.capture[field.key] = { ...(draftLayout.capture[field.key] ?? { visibility }), showWhen: next };
                          })
                        }
                      />
                    ) : null}
                  </td>
                  <td data-label="Overview" className="py-2 pr-3">
                    {surfaceAllowed(field, "overview") ? (
                      <input
                        type="checkbox"
                        aria-label={`${field.label} on the overview`}
                        className="size-4"
                        checked={onOverview.has(field.key)}
                        disabled={!canManage}
                        onChange={(event) =>
                          withLayout(update, model, (draftLayout) => {
                            if (event.target.checked) addToOverview(draftLayout, field, catalog);
                            else removeFromOverview(draftLayout, field.key);
                          })
                        }
                      />
                    ) : null}
                  </td>
                  <td data-label="Quick Facts" className="py-2 pr-3">
                    {surfaceAllowed(field, "quickFacts") ? (
                      <input
                        type="checkbox"
                        aria-label={`${field.label} in Quick Facts`}
                        className="size-4"
                        checked={inFacts.has(field.key)}
                        disabled={!canManage}
                        onChange={(event) =>
                          withLayout(update, model, (draftLayout) => {
                            if (event.target.checked) {
                              let group = draftLayout.quickFacts.find((entry) => entry.key === "additional");
                              if (!group) {
                                group = { key: "additional", fields: [] };
                                draftLayout.quickFacts.push(group);
                              }
                              group.fields.push({ field: field.key });
                            } else {
                              for (const group of draftLayout.quickFacts) group.fields = group.fields.filter((entry) => entry.field !== field.key);
                              draftLayout.quickFacts = draftLayout.quickFacts.filter((group) => group.fields.length > 0);
                            }
                          })
                        }
                      />
                    ) : null}
                  </td>
                  <td data-label="Register" className="py-2">
                    {surfaceAllowed(field, "register") && defaultView ? (
                      <input
                        type="checkbox"
                        aria-label={`${field.label} in the register`}
                        className="size-4"
                        checked={inRegister.has(field.key)}
                        disabled={!canManage}
                        onChange={(event) =>
                          update((draft) => {
                            const view = draft.register.views.find((entry) => entry.id === draft.register.defaultViewId);
                            if (!view) return;
                            if (event.target.checked) view.columns.push({ field: field.key });
                            else view.columns = view.columns.filter((column) => column.field !== field.key);
                          })
                        }
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview / Quick Facts / header designer with live preview
// ---------------------------------------------------------------------------

type DragPayload =
  | { type: "section"; section: number }
  | { type: "cell"; section: number; row: number; cell: number }
  | { type: "fact"; group: number; entry: number };

function readDrag(event: DragEvent): DragPayload | null {
  try {
    return JSON.parse(event.dataTransfer.getData("application/x-employment-layout")) as DragPayload;
  } catch {
    return null;
  }
}

function startDrag(event: DragEvent, payload: DragPayload) {
  event.dataTransfer.setData("application/x-employment-layout", JSON.stringify(payload));
  event.dataTransfer.effectAllowed = "move";
}

export function ConfigLayoutPanel(editor: EditorProps) {
  const { doc, update, catalog, canManage } = editor;
  const choice = useModelChoice(editor);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [viewer, setViewer] = useState<"full" | "no-pay" | "employee">("full");
  const [showEmpty, setShowEmpty] = useState(false);
  const model = choice.model;
  const layout = model ? (doc.models[model.code] ?? fallbackLayout(model.recordKind)) : null;

  const access: ViewerAccess = viewer === "full" ? { remuneration: true, hr: true } : viewer === "no-pay" ? { remuneration: false, hr: true } : { remuneration: true, hr: false };
  const preview = useMemo(() => {
    if (!model || !layout) return null;
    const emptyFields = showEmpty
      ? new Set([...catalog.values()].filter((field) => field.source === "custom" || ["document_reference", "notes", "signed_date"].includes(field.key)).map((field) => field.key))
      : undefined;
    const context = sampleDisplayContext({
      layout,
      catalog,
      recordKind: model.recordKind,
      modelName: model.name,
      modelCode: model.code,
      access,
      emptyFieldDisplay: doc.emptyFieldDisplay,
      emptyFields,
    });
    return { sections: resolveOverviewSections(context), quickFacts: resolveQuickFacts(context) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, layout, catalog, viewer, showEmpty, doc.emptyFieldDisplay]);

  if (!model || !layout) return <p className="text-sm text-muted-foreground">No employment models.</p>;

  const fields = fieldsFor(catalog, model);
  const placed = placedFields(layout);
  const facts = quickFactFields(layout);
  const edit = (mutate: (draftLayout: ModelLayout) => void) => withLayout(update, model, mutate);
  const factCount = facts.size;

  return (
    <div className="space-y-4">
      <ModelPicker {...choice} id="layout-model" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {/* Header */}
          <section className="space-y-3 rounded-lg border border-border p-4">
            <h2 className="text-sm font-semibold text-heading">Header</h2>
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <FieldLabel htmlFor="header-title">Title</FieldLabel>
                <select
                  id="header-title"
                  className={cn(SELECT_CLASS, "mt-2 w-56")}
                  value={layout.header.titleField}
                  disabled={!canManage}
                  onChange={(event) => edit((draftLayout) => void (draftLayout.header.titleField = event.target.value as ModelLayout["header"]["titleField"]))}
                >
                  <option value="job_title">Job title</option>
                  <option value="position">Position</option>
                  <option value="employment_model">Employment model</option>
                </select>
              </div>
            </div>
            <fieldset>
              <legend className="text-sm font-medium">Status chips (in order)</legend>
              <ul className="mt-2 flex flex-wrap gap-2">
                {HEADER_CHIPS.map((chip) => {
                  const index = layout.header.chips.indexOf(chip.key);
                  return (
                    <li key={chip.key} className="flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-xs">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          className="size-3.5"
                          checked={index !== -1}
                          disabled={!canManage}
                          onChange={(event) =>
                            edit((draftLayout) => {
                              draftLayout.header.chips = event.target.checked
                                ? [...draftLayout.header.chips, chip.key]
                                : draftLayout.header.chips.filter((entry) => entry !== chip.key);
                            })
                          }
                        />
                        {chip.label}
                      </label>
                      {index > 0 ? (
                        <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move ${chip.label} earlier`} disabled={!canManage} onClick={() => edit((draftLayout) => moveItem(draftLayout.header.chips, index, -1))}>
                          <ArrowLeft />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          </section>

          {/* Quick Facts */}
          <section className="space-y-3 rounded-lg border border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-heading">Quick Facts</h2>
              <span className={cn("text-xs", factCount > MAX_QUICK_FACTS ? "text-destructive" : "text-muted-foreground")}>
                {factCount} of {MAX_QUICK_FACTS} fields
              </span>
            </div>
            <p className="text-xs text-muted-foreground">Independent of the overview. A field may appear in both.</p>
            {layout.quickFacts.map((group, groupIndex) => (
              <div key={`${group.key}-${groupIndex}`} className="space-y-2 rounded-md border border-border/70 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="Group title"
                    className="h-8 w-48 text-sm"
                    value={group.label ?? ""}
                    placeholder={QUICK_FACT_GROUP_LABELS[group.key] ?? group.key}
                    disabled={!canManage}
                    onChange={(event) => edit((draftLayout) => void (draftLayout.quickFacts[groupIndex].label = event.target.value || undefined))}
                  />
                  <span className="flex gap-1">
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Move group up" disabled={!canManage || groupIndex === 0} onClick={() => edit((draftLayout) => moveItem(draftLayout.quickFacts, groupIndex, -1))}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Move group down" disabled={!canManage || groupIndex === layout.quickFacts.length - 1} onClick={() => edit((draftLayout) => moveItem(draftLayout.quickFacts, groupIndex, 1))}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Remove group" disabled={!canManage} onClick={() => edit((draftLayout) => void draftLayout.quickFacts.splice(groupIndex, 1))}>
                      <X />
                    </Button>
                  </span>
                </div>
                <ol
                  className="space-y-1"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    const payload = readDrag(event);
                    if (!payload || payload.type !== "fact" || !canManage) return;
                    edit((draftLayout) => {
                      const [moved] = draftLayout.quickFacts[payload.group].fields.splice(payload.entry, 1);
                      if (moved) draftLayout.quickFacts[groupIndex].fields.push(moved);
                    });
                  }}
                >
                  {group.fields.map((entry, entryIndex) => {
                    const field = catalog.get(entry.field);
                    return (
                      <li
                        key={entry.field}
                        draggable={canManage}
                        onDragStart={(event) => startDrag(event, { type: "fact", group: groupIndex, entry: entryIndex })}
                        className="flex flex-wrap items-center gap-1.5 rounded border border-border/60 bg-card px-2 py-1 text-xs"
                      >
                        <GripVertical className="size-3.5 cursor-grab text-muted-foreground" aria-hidden />
                        <span className="min-w-28 font-medium">{field?.label ?? entry.field}</span>
                        <Input
                          aria-label={`Label for ${field?.label ?? entry.field}`}
                          className="h-7 w-32 text-xs"
                          value={entry.label ?? ""}
                          placeholder="Label override"
                          disabled={!canManage}
                          onChange={(event) => edit((draftLayout) => void (draftLayout.quickFacts[groupIndex].fields[entryIndex].label = event.target.value || undefined))}
                        />
                        <EmptySelect
                          value={entry.emptyDisplay}
                          disabled={!canManage}
                          onChange={(value) => edit((draftLayout) => void (draftLayout.quickFacts[groupIndex].fields[entryIndex].emptyDisplay = value))}
                        />
                        <span className="ml-auto flex gap-0.5">
                          <Button type="button" size="icon-xs" variant="ghost" aria-label="Move up" disabled={!canManage || entryIndex === 0} onClick={() => edit((draftLayout) => moveItem(draftLayout.quickFacts[groupIndex].fields, entryIndex, -1))}>
                            <ArrowUp />
                          </Button>
                          <Button type="button" size="icon-xs" variant="ghost" aria-label="Move down" disabled={!canManage || entryIndex === group.fields.length - 1} onClick={() => edit((draftLayout) => moveItem(draftLayout.quickFacts[groupIndex].fields, entryIndex, 1))}>
                            <ArrowDown />
                          </Button>
                          <Button type="button" size="icon-xs" variant="ghost" aria-label="Remove" disabled={!canManage} onClick={() => edit((draftLayout) => void draftLayout.quickFacts[groupIndex].fields.splice(entryIndex, 1))}>
                            <X />
                          </Button>
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <select
                  aria-label={`Add a field to ${group.label ?? QUICK_FACT_GROUP_LABELS[group.key] ?? group.key}`}
                  className={SMALL_SELECT_CLASS}
                  value=""
                  disabled={!canManage}
                  onChange={(event) => {
                    const key = event.target.value;
                    if (key) edit((draftLayout) => void draftLayout.quickFacts[groupIndex].fields.push({ field: key }));
                  }}
                >
                  <option value="">Add field…</option>
                  {fields
                    .filter((field) => surfaceAllowed(field, "quickFacts") && !facts.has(field.key))
                    .map((field) => (
                      <option key={field.key} value={field.key}>
                        {field.label}
                      </option>
                    ))}
                </select>
              </div>
            ))}
            <select
              aria-label="Add a Quick Facts group"
              className={SMALL_SELECT_CLASS}
              value=""
              disabled={!canManage}
              onChange={(event) => {
                const key = event.target.value;
                if (key) edit((draftLayout) => void draftLayout.quickFacts.push({ key, fields: [] }));
              }}
            >
              <option value="">Add group…</option>
              {QUICK_FACT_GROUPS.filter((group) => !layout.quickFacts.some((entry) => entry.key === group.key)).map((group) => (
                <option key={group.key} value={group.key}>
                  {group.label}
                </option>
              ))}
            </select>
          </section>

          {/* Overview */}
          <section className="space-y-3 rounded-lg border border-border p-4">
            <h2 className="text-sm font-semibold text-heading">Overview sections</h2>
            <p className="text-xs text-muted-foreground">
              Up to four columns per row. Drag sections or fields, or use the arrow buttons. Sections with nothing to show
              are left out automatically.
            </p>
            {layout.overview.map((section, sectionIndex) => (
              <div
                key={`${section.key}-${sectionIndex}`}
                className={cn("space-y-2 rounded-md border border-border/70 p-3", !section.enabled && "opacity-60")}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  const payload = readDrag(event);
                  if (!payload || payload.type !== "section" || !canManage || payload.section === sectionIndex) return;
                  edit((draftLayout) => {
                    const [moved] = draftLayout.overview.splice(payload.section, 1);
                    draftLayout.overview.splice(sectionIndex, 0, moved);
                  });
                }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span draggable={canManage} onDragStart={(event) => startDrag(event, { type: "section", section: sectionIndex })} className="cursor-grab" aria-hidden>
                    <GripVertical className="size-4 text-muted-foreground" />
                  </span>
                  <Input
                    aria-label="Section title"
                    className="h-8 w-52 text-sm font-medium"
                    value={section.label ?? ""}
                    placeholder={SECTION_LABELS[section.key] ?? section.key}
                    disabled={!canManage}
                    onChange={(event) => edit((draftLayout) => void (draftLayout.overview[sectionIndex].label = event.target.value || undefined))}
                  />
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" className="size-3.5" checked={section.enabled} disabled={!canManage} onChange={(event) => edit((draftLayout) => void (draftLayout.overview[sectionIndex].enabled = event.target.checked))} />
                    Shown
                  </label>
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" className="size-3.5" checked={section.collapsed === true} disabled={!canManage} onChange={(event) => edit((draftLayout) => void (draftLayout.overview[sectionIndex].collapsed = event.target.checked || undefined))} />
                    Collapsed
                  </label>
                  <EmptySelect value={section.emptyDisplay} disabled={!canManage} onChange={(value) => edit((draftLayout) => void (draftLayout.overview[sectionIndex].emptyDisplay = value))} />
                  <span className="ml-auto flex gap-0.5">
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Move section up" disabled={!canManage || sectionIndex === 0} onClick={() => edit((draftLayout) => moveItem(draftLayout.overview, sectionIndex, -1))}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Move section down" disabled={!canManage || sectionIndex === layout.overview.length - 1} onClick={() => edit((draftLayout) => moveItem(draftLayout.overview, sectionIndex, 1))}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Remove section" disabled={!canManage} onClick={() => edit((draftLayout) => void draftLayout.overview.splice(sectionIndex, 1))}>
                      <X />
                    </Button>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  Show section{" "}
                  <ConditionEditor
                    idPrefix={`section-${sectionIndex}`}
                    conditions={section.showWhen}
                    fields={fields}
                    disabled={!canManage}
                    onChange={(next) => edit((draftLayout) => void (draftLayout.overview[sectionIndex].showWhen = next))}
                  />
                </div>
                {section.rows.map((row, rowIndex) => {
                  const width = rowWidth(row, catalog);
                  return (
                    <div
                      key={rowIndex}
                      className="flex flex-wrap items-center gap-1.5 rounded border border-dashed border-border p-1.5"
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        const payload = readDrag(event);
                        if (!payload || payload.type !== "cell" || !canManage) return;
                        event.stopPropagation();
                        edit((draftLayout) => {
                          const source = draftLayout.overview[payload.section].rows[payload.row];
                          const [moved] = source.cells.splice(payload.cell, 1);
                          if (!moved) return;
                          const target = draftLayout.overview[sectionIndex].rows[rowIndex];
                          if (target.cells.length >= 4 || rowWidth(target, catalog) + (moved.span ?? catalog.get(moved.field)?.defaultSpan ?? 1) > 4) {
                            source.cells.splice(payload.cell, 0, moved);
                            return;
                          }
                          target.cells.push(moved);
                          draftLayout.overview[payload.section].rows = draftLayout.overview[payload.section].rows.filter((entry) => entry.cells.length > 0);
                        });
                      }}
                    >
                      <span className="w-12 text-[0.6875rem] text-muted-foreground">Row {rowIndex + 1}</span>
                      {row.cells.map((cell, cellIndex) => {
                        const field = catalog.get(cell.field);
                        const span = cell.span ?? field?.defaultSpan ?? 1;
                        return (
                          <span
                            key={cell.field}
                            draggable={canManage}
                            onDragStart={(event) => {
                              event.stopPropagation();
                              startDrag(event, { type: "cell", section: sectionIndex, row: rowIndex, cell: cellIndex });
                            }}
                            className="flex items-center gap-1 rounded bg-muted px-1.5 py-1 text-xs"
                          >
                            <GripVertical className="size-3 cursor-grab text-muted-foreground" aria-hidden />
                            {field?.label ?? cell.field}
                            {field?.kind === "widget" ? null : (
                              <select
                                aria-label={`Width of ${field?.label ?? cell.field}`}
                                className="h-6 rounded border border-input bg-card px-1 text-[0.6875rem]"
                                value={span}
                                disabled={!canManage}
                                onChange={(event) => edit((draftLayout) => void (draftLayout.overview[sectionIndex].rows[rowIndex].cells[cellIndex].span = Number(event.target.value) as Span))}
                              >
                                {[1, 2, 3, 4].map((value) => (
                                  <option key={value} value={value} disabled={width - span + value > 4}>
                                    {value}/4
                                  </option>
                                ))}
                              </select>
                            )}
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move ${field?.label ?? cell.field} left`} disabled={!canManage || cellIndex === 0} onClick={() => edit((draftLayout) => moveItem(draftLayout.overview[sectionIndex].rows[rowIndex].cells, cellIndex, -1))}>
                              <ArrowLeft />
                            </Button>
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move ${field?.label ?? cell.field} right`} disabled={!canManage || cellIndex === row.cells.length - 1} onClick={() => edit((draftLayout) => moveItem(draftLayout.overview[sectionIndex].rows[rowIndex].cells, cellIndex, 1))}>
                              <ArrowRight />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`Remove ${field?.label ?? cell.field}`}
                              disabled={!canManage}
                              onClick={() =>
                                edit((draftLayout) => {
                                  const target = draftLayout.overview[sectionIndex];
                                  target.rows[rowIndex].cells.splice(cellIndex, 1);
                                  target.rows = target.rows.filter((entry) => entry.cells.length > 0);
                                })
                              }
                            >
                              <X />
                            </Button>
                          </span>
                        );
                      })}
                      <span className="ml-auto flex items-center gap-0.5">
                        <span className="text-[0.6875rem] text-muted-foreground">{width}/4</span>
                        {width < 4 && row.cells.length < 4 ? (
                          <select
                            aria-label={`Add a field to row ${rowIndex + 1}`}
                            className="h-6 rounded border border-input bg-card px-1 text-[0.6875rem]"
                            value=""
                            disabled={!canManage}
                            onChange={(event) => {
                              const key = event.target.value;
                              if (key) edit((draftLayout) => void draftLayout.overview[sectionIndex].rows[rowIndex].cells.push({ field: key, span: 1 }));
                            }}
                          >
                            <option value="">+ field</option>
                            {fields
                              .filter((field) => field.kind !== "widget" && !placed.has(field.key) && surfaceAllowed(field, "overview"))
                              .map((field) => (
                                <option key={field.key} value={field.key}>
                                  {field.label}
                                </option>
                              ))}
                          </select>
                        ) : null}
                        <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move row ${rowIndex + 1} up`} disabled={!canManage || rowIndex === 0} onClick={() => edit((draftLayout) => moveItem(draftLayout.overview[sectionIndex].rows, rowIndex, -1))}>
                          <ArrowUp />
                        </Button>
                        <Button type="button" size="icon-xs" variant="ghost" aria-label={`Move row ${rowIndex + 1} down`} disabled={!canManage || rowIndex === section.rows.length - 1} onClick={() => edit((draftLayout) => moveItem(draftLayout.overview[sectionIndex].rows, rowIndex, 1))}>
                          <ArrowDown />
                        </Button>
                      </span>
                    </div>
                  );
                })}
                <select
                  aria-label={`Add a row to ${section.label ?? SECTION_LABELS[section.key]}`}
                  className={SMALL_SELECT_CLASS}
                  value=""
                  disabled={!canManage}
                  onChange={(event) => {
                    const key = event.target.value;
                    const field = catalog.get(key);
                    if (field) edit((draftLayout) => void draftLayout.overview[sectionIndex].rows.push({ cells: [{ field: key, ...(field.kind === "widget" ? { span: 4 as Span } : {}) }] }));
                  }}
                >
                  <option value="">Add a row with…</option>
                  {fields
                    .filter((field) => !placed.has(field.key) && surfaceAllowed(field, "overview"))
                    .map((field) => (
                      <option key={field.key} value={field.key}>
                        {field.label}
                        {field.kind === "widget" ? " (component)" : ""}
                      </option>
                    ))}
                </select>
              </div>
            ))}
            <select
              aria-label="Add a section"
              className={SMALL_SELECT_CLASS}
              value=""
              disabled={!canManage}
              onChange={(event) => {
                const key = event.target.value;
                if (key) edit((draftLayout) => void draftLayout.overview.push({ key, enabled: true, rows: [] }));
              }}
            >
              <option value="">Add section…</option>
              {SECTION_CATALOGUE.filter((entry) => !layout.overview.some((section) => section.key === entry.key)).map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {entry.label}
                </option>
              ))}
            </select>
          </section>
        </div>

        {/* Live preview */}
        <section aria-label="Live preview" className="space-y-3 xl:sticky xl:top-4 xl:self-start">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-heading">Preview · sample data</h2>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Preview as" className={SMALL_SELECT_CLASS} value={viewer} onChange={(event) => setViewer(event.target.value as typeof viewer)}>
                <option value="full">As HR with pay access</option>
                <option value="no-pay">As a viewer without pay access</option>
                <option value="employee">As the employee</option>
              </select>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" className="size-3.5" checked={showEmpty} onChange={(event) => setShowEmpty(event.target.checked)} /> Empty values
              </label>
              <Button type="button" size="icon-sm" variant={viewport === "desktop" ? "secondary" : "ghost"} aria-label="Desktop width" aria-pressed={viewport === "desktop"} onClick={() => setViewport("desktop")}>
                <Monitor />
              </Button>
              <Button type="button" size="icon-sm" variant={viewport === "mobile" ? "secondary" : "ghost"} aria-label="Phone width" aria-pressed={viewport === "mobile"} onClick={() => setViewport("mobile")}>
                <Smartphone />
              </Button>
            </div>
          </div>
          <div className={cn("space-y-4 rounded-lg border border-border bg-background p-3", viewport === "mobile" && "mx-auto max-w-[380px]")} inert>
            <RecordBand
              title={layout.header.titleField === "employment_model" ? model.name : layout.header.titleField === "position" ? "Senior Accountant (position)" : "Senior Accountant"}
              subtitle="Alex Sample"
              chips={
                <>
                  {layout.header.chips.map((chip) => (
                    <RecordBandChip key={chip} label={HEADER_CHIPS.find((entry) => entry.key === chip)?.label.split(" (")[0] ?? chip} />
                  ))}
                </>
              }
            />
            <div className={cn("grid gap-4", viewport === "desktop" && "md:grid-cols-[minmax(0,1fr)_14rem]")}>
              <div className="min-w-0 space-y-4">
                <EmploymentOverviewSections
                  sections={preview?.sections ?? []}
                  renderWidget={(field, { sectionLabel }) => (
                    <div className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                      {catalog.get(field)?.label ?? field} ({sectionLabel}) · existing component, unchanged
                    </div>
                  )}
                />
              </div>
              <div className={cn(viewport === "desktop" ? "md:order-last" : "order-first")}>
                <EmploymentQuickFacts groups={preview?.quickFacts ?? []} person={<p className="text-sm font-medium">Alex Sample · #E0001</p>} />
              </div>
            </div>
          </div>
          <FieldHint>
            The preview uses the same renderer as the record page with synthetic values; it never reads or changes a
            real record. Field access is applied as for the chosen viewer
            {canReadField({ access: "REMUNERATION" }, access) ? "" : " (pay fields are removed, not blanked)"}.
          </FieldHint>
        </section>
      </div>
    </div>
  );
}

function EmptySelect({ value, onChange, disabled }: { value: EmptyDisplay | undefined; onChange: (value: EmptyDisplay | undefined) => void; disabled: boolean }) {
  return (
    <select
      aria-label="When empty"
      className="h-7 rounded border border-input bg-card px-1 text-[0.6875rem]"
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onChange((event.target.value || undefined) as EmptyDisplay | undefined)}
    >
      <option value="">Empty: default</option>
      {EMPTY_DISPLAYS.map((mode) => (
        <option key={mode.key} value={mode.key}>
          Empty: {mode.label.replace(/^Show /, "").replace(/^Hide empty fields$/, "hide")}
        </option>
      ))}
    </select>
  );
}

/** "Read-only on the form" setting of a capture rule (a configuration toggle). */
function isLockedOnForm(rule: { readOnly?: boolean } | undefined): boolean {
  return rule?.readOnly === true;
}

function setLockedOnForm(update: EditorProps["update"], model: WorkspaceModel, key: string, locked: boolean) {
  withLayout(update, model, (draftLayout) => {
    draftLayout.capture[key] = { ...(draftLayout.capture[key] ?? { visibility: "OPTIONAL" }), readOnly: locked || undefined };
  });
}
