"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, CloudUpload, History, RotateCcw, Save, ShieldCheck, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDateTime } from "@/src/lib/format";
import {
  createEmploymentModel,
  discardConfigDraft,
  publishConfigDraft,
  restoreConfigVersion,
  saveConfigDraft,
  updateEmploymentModel,
  validateConfigDraft,
  type ConfigActionState,
} from "@/src/modules/employment-config/actions/employment-config";
import type { ConfigWorkspace, WorkspaceModel } from "@/src/modules/employment-config/data/get-config-workspace";
import { buildCatalog } from "@/src/modules/employment-config/lib/catalog";
import {
  EMPTY_DISPLAYS,
  type EmploymentConfigDocument,
  IDENTIFICATION_MODES,
  MILESTONE_KINDS,
  OPERATING_MODELS,
  type OperatingModel,
  REGISTER_SUMMARIES,
} from "@/src/modules/employment-config/lib/config-document";
import { buildTemplate, fallbackLayout } from "@/src/modules/employment-config/lib/templates";
import { classifyChanges } from "@/src/modules/employment-config/lib/validate-document";
import { ConfigFieldsPanel } from "./config-fields-panel";
import { ConfigDisplayPanel, ConfigLayoutPanel } from "./config-layout-designer";
import { ConfigRegisterPanel } from "./config-register-panel";
import { SELECT_CLASS, useConfigAction } from "./use-config-action";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export type EditorProps = {
  doc: EmploymentConfigDocument;
  update: (mutate: (doc: EmploymentConfigDocument) => void) => void;
  catalog: ReturnType<typeof buildCatalog>;
  workspace: ConfigWorkspace;
  canManage: boolean;
};

const TABS = [
  { key: "general", label: "Operating model" },
  { key: "models", label: "Employment models" },
  { key: "fields", label: "Fields" },
  { key: "display", label: "Display configuration" },
  { key: "layouts", label: "Overview & Quick Facts" },
  { key: "register", label: "Register views" },
  { key: "history", label: "History" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function IssueList({ issues }: { issues: NonNullable<ConfigActionState["issues"]> }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm" aria-label="Validation results">
      {issues.map((issue, index) => (
        <li key={index} className={cn("flex items-start gap-2", issue.level === "error" ? "text-destructive" : "text-warning-ink")}>
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="sr-only">{issue.level}: </span>
            {issue.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ConfigWorkspaceEditor({
  workspace,
  canManage,
  canPublish,
}: {
  workspace: ConfigWorkspace;
  canManage: boolean;
  canPublish: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialTab = TABS.some((tab) => tab.key === searchParams.get("tab")) ? (searchParams.get("tab") as TabKey) : "general";
  const [tab, setTab] = useState<TabKey>(initialTab);
  const startingDoc = workspace.draft?.document ?? workspace.published.document;
  const [doc, setDoc] = useState<EmploymentConfigDocument>(startingDoc);
  const [dirty, setDirty] = useState(false);
  const [issues, setIssues] = useState<NonNullable<ConfigActionState["issues"]>>([]);
  const catalog = useMemo(() => buildCatalog(doc, workspace.customFields), [doc, workspace.customFields]);

  const update = (mutate: (draft: EmploymentConfigDocument) => void) => {
    setDoc((previous) => {
      const next = structuredClone(previous);
      mutate(next);
      return next;
    });
    setDirty(true);
  };

  const [, saveAction, saving] = useConfigAction(saveConfigDraft, (result) => {
    if (result.status === "success") setDirty(false);
    setIssues(result.issues ?? []);
  });
  const [, validateAction, validating] = useConfigAction(validateConfigDraft, (result) => setIssues(result.issues ?? []));
  const [, publishAction, publishing] = useConfigAction(publishConfigDraft, (result) => setIssues(result.issues ?? []));
  const [, discardAction, discarding] = useConfigAction(discardConfigDraft);

  const pending = useMemo(() => {
    const { changes } = classifyChanges(workspace.published.document, doc, (key) => catalog.get(key)?.label ?? key);
    return changes;
  }, [workspace.published.document, doc, catalog]);

  function chooseTab(next: TabKey) {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const editor: EditorProps = { doc, update, catalog, workspace, canManage };
  const serialized = JSON.stringify(doc);

  return (
    <div className="space-y-6">
      <section aria-label="Configuration status" className="space-y-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
          <span>
            In force:{" "}
            <span className="font-medium text-heading">
              {workspace.published.versionNumber === null
                ? "built-in configuration (State Enterprise template)"
                : `version ${workspace.published.versionNumber}`}
            </span>
          </span>
          {workspace.draft ? (
            <Badge variant="warning">Draft saved {formatDisplayDateTime(workspace.draft.updatedAt)}</Badge>
          ) : (
            <Badge variant="secondary">No draft</Badge>
          )}
          {dirty ? <Badge variant="info">Unsaved changes</Badge> : null}
          {workspace.reviewCount > 0 ? (
            <Badge variant="warning">{workspace.reviewCount} record(s) need a model review</Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          Edit, preview and validate a draft; nothing changes for users until it is published. Publishing never
          reclassifies or rewrites existing records, and custom fields never feed payroll, gratuity or leave.
        </p>
        {canManage ? (
          <div className="flex flex-wrap items-end gap-2">
            <form onSubmit={saveAction}>
              <input type="hidden" name="document" value={serialized} />
              <Button type="submit" disabled={saving || (!dirty && Boolean(workspace.draft))}>
                <Save />
                {saving ? "Saving…" : "Save draft"}
              </Button>
            </form>
            <form onSubmit={validateAction}>
              <input type="hidden" name="document" value={serialized} />
              <Button type="submit" variant="outline" disabled={validating}>
                <CheckCircle2 />
                {validating ? "Checking…" : "Validate"}
              </Button>
            </form>
            {workspace.draft ? (
              <form onSubmit={discardAction}>
                <Button type="submit" variant="ghost" disabled={discarding}>
                  <Trash2 />
                  Discard draft
                </Button>
              </form>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">You can view the configuration. Changing it needs the “manage employment configuration” permission.</p>
        )}
        {pending.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              {pending.length} change(s) from the configuration in force ·{" "}
              {pending.filter((change) => change.kind === "BEHAVIOUR").length} behaviour,{" "}
              {pending.filter((change) => change.kind === "PRESENTATION").length} presentation
            </summary>
            <ul className="mt-2 space-y-1">
              {pending.map((change, index) => (
                <li key={index} className="flex gap-2">
                  <Badge variant={change.kind === "BEHAVIOUR" ? "warning" : "secondary"}>
                    {change.kind === "BEHAVIOUR" ? "Behaviour" : "Presentation"}
                  </Badge>
                  <span>{change.text}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {canPublish && workspace.draft ? (
          <form onSubmit={publishAction} className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <div className="min-w-64 flex-1">
              <FieldLabel htmlFor="publish-note">Publication note</FieldLabel>
              <Input id="publish-note" name="note" maxLength={500} className="mt-2" placeholder="Why this change (kept in history)" />
            </div>
            <Button type="submit" disabled={publishing || dirty}>
              <CloudUpload />
              {publishing ? "Publishing…" : "Publish draft"}
            </Button>
            {dirty ? <FieldHint>Save the draft before publishing.</FieldHint> : null}
          </form>
        ) : null}
        <IssueList issues={issues} />
      </section>

      <div role="tablist" aria-label="Employment configuration" className="flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1">
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            onClick={() => chooseTab(entry.key)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              tab === entry.key ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label={TABS.find((entry) => entry.key === tab)?.label}>
        {tab === "general" ? <GeneralPanel {...editor} /> : null}
        {tab === "models" ? <ModelsPanel {...editor} /> : null}
        {tab === "fields" ? <ConfigFieldsPanel {...editor} /> : null}
        {tab === "display" ? <ConfigDisplayPanel {...editor} /> : null}
        {tab === "layouts" ? <ConfigLayoutPanel {...editor} /> : null}
        {tab === "register" ? <ConfigRegisterPanel {...editor} /> : null}
        {tab === "history" ? <HistoryPanel workspace={workspace} canManage={canManage} /> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Operating model, identification, milestones
// ---------------------------------------------------------------------------

function GeneralPanel({ doc, update, workspace, canManage, catalog }: EditorProps) {
  const [candidate, setCandidate] = useState<OperatingModel>(doc.operatingModel);
  const impact = useMemo(() => {
    if (candidate === doc.operatingModel) return null;
    const template = buildTemplate(candidate);
    return classifyChanges(doc, mergeTemplate(doc, template), (key) => catalog.get(key)?.label ?? key);
  }, [candidate, doc, catalog]);
  const contractModels = workspace.models.filter((model) => model.recordKind === "CONTRACT" && model.isActive);
  const totalRecords = workspace.models.reduce((sum, model) => sum + model.recordCount, 0);

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-4">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Organisation operating model</h2>
        <p className="text-sm text-muted-foreground">
          A starting template, not a rule set. Applying one replaces the draft&apos;s layouts and defaults; it never
          changes an existing record&apos;s employment model or data ({totalRecords} record(s) keep theirs).
        </p>
        <div className="space-y-2">
          {OPERATING_MODELS.map((model) => (
            <label key={model.key} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="operatingModel"
                value={model.key}
                checked={candidate === model.key}
                onChange={() => setCandidate(model.key)}
                disabled={!canManage}
                className="mt-1 size-4"
              />
              <span>
                <span className="font-medium">{model.label}</span>
                {doc.operatingModel === model.key ? <span className="text-muted-foreground"> · current</span> : null}
                <span className="block text-xs text-muted-foreground">{model.description}</span>
              </span>
            </label>
          ))}
        </div>
        {impact ? (
          <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
            <p className="font-medium">Impact preview: {impact.changes.length} change(s)</p>
            <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
              {impact.changes.map((change, index) => (
                <li key={index}>
                  <span className={change.kind === "BEHAVIOUR" ? "text-warning-ink" : "text-muted-foreground"}>
                    {change.kind === "BEHAVIOUR" ? "Behaviour" : "Presentation"}
                  </span>{" "}
                  · {change.text}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Records are not reclassified. Standard field labels and layouts for models the template does not
              cover are kept.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={!canManage}
              onClick={() => update((draft) => Object.assign(draft, mergeTemplate(draft, buildTemplate(candidate))))}
            >
              Apply {OPERATING_MODELS.find((model) => model.key === candidate)?.label} template to the draft
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-4">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Defaults</h2>
        <div>
          <FieldLabel htmlFor="defaultModelCode">Default model for new records</FieldLabel>
          <select
            id="defaultModelCode"
            className={cn(SELECT_CLASS, "mt-2")}
            value={doc.defaultModelCode}
            disabled={!canManage}
            onChange={(event) => update((draft) => void (draft.defaultModelCode = event.target.value))}
          >
            {contractModels.map((model) => (
              <option key={model.code} value={model.code}>
                {model.name}
              </option>
            ))}
          </select>
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Contract identification &amp; numbering</legend>
          <div className="mt-2 space-y-2">
            {IDENTIFICATION_MODES.map((mode) => (
              <label key={mode.key} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="identification"
                  checked={doc.identification.mode === mode.key}
                  disabled={!canManage}
                  onChange={() => update((draft) => void (draft.identification = { mode: mode.key }))}
                  className="mt-1 size-4"
                />
                <span>
                  <span className="font-medium">{mode.label}</span>
                  <span className="block text-xs text-muted-foreground">{mode.description}</span>
                </span>
              </label>
            ))}
          </div>
          <FieldHint>
            The internal reference (ER-…) is assigned to every record and never changes. Existing official numbers
            are kept whatever mode is chosen.
          </FieldHint>
        </fieldset>
        <div>
          <FieldLabel htmlFor="emptyFieldDisplay">Empty fields</FieldLabel>
          <select
            id="emptyFieldDisplay"
            className={cn(SELECT_CLASS, "mt-2")}
            value={doc.emptyFieldDisplay}
            disabled={!canManage}
            onChange={(event) => update((draft) => void (draft.emptyFieldDisplay = event.target.value as typeof draft.emptyFieldDisplay))}
          >
            {EMPTY_DISPLAYS.map((mode) => (
              <option key={mode.key} value={mode.key}>
                {mode.label}
              </option>
            ))}
          </select>
          <FieldHint>Sections and fields can override this.</FieldHint>
        </div>
        <div>
          <FieldLabel htmlFor="registerSummary">Register summary</FieldLabel>
          <select
            id="registerSummary"
            className={cn(SELECT_CLASS, "mt-2")}
            value={doc.register.summary}
            disabled={!canManage}
            onChange={(event) => update((draft) => void (draft.register.summary = event.target.value as typeof draft.register.summary))}
          >
            {REGISTER_SUMMARIES.map((summary) => (
              <option key={summary.key} value={summary.key}>
                {summary.label}
              </option>
            ))}
          </select>
          <FieldHint>Gratuity exposure is shown only to users with remuneration access.</FieldHint>
        </div>
      </section>

      <section className="space-y-4 lg:col-span-2">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Milestones</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <FieldLabel htmlFor="terminology">Register column wording</FieldLabel>
            <select
              id="terminology"
              className={cn(SELECT_CLASS, "mt-2")}
              value={doc.milestones.terminology}
              disabled={!canManage}
              onChange={(event) =>
                update((draft) => void (draft.milestones.terminology = event.target.value === "NEARING_END" ? "NEARING_END" : "NEXT_MILESTONE"))
              }
            >
              <option value="NEARING_END">Nearing end</option>
              <option value="NEXT_MILESTONE">Next milestone</option>
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="dueSoonDays">“Due soon” window (days)</FieldLabel>
            <Input
              id="dueSoonDays"
              type="number"
              min={1}
              max={365}
              className="mt-2"
              value={doc.milestones.dueSoonDays}
              disabled={!canManage}
              onChange={(event) => update((draft) => void (draft.milestones.dueSoonDays = clamp(event.target.value, 1, 365, draft.milestones.dueSoonDays)))}
            />
          </div>
          <div>
            <FieldLabel htmlFor="renewalReviewDays">Renewal review before expiry (days)</FieldLabel>
            <Input
              id="renewalReviewDays"
              type="number"
              min={1}
              max={730}
              className="mt-2"
              value={doc.milestones.renewalReviewDays}
              disabled={!canManage}
              onChange={(event) =>
                update((draft) => void (draft.milestones.renewalReviewDays = clamp(event.target.value, 1, 730, draft.milestones.renewalReviewDays)))
              }
            />
            <FieldHint>Also the window for the contract countdown in Quick Facts.</FieldHint>
          </div>
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Milestones tracked (first wins on the same date)</legend>
          <ol className="mt-2 grid gap-1 md:grid-cols-2">
            {MILESTONE_KINDS.map((kind) => {
              const index = doc.milestones.kinds.indexOf(kind.key);
              const on = index !== -1;
              return (
                <li key={kind.key} className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-2 py-1 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={on}
                      disabled={!canManage}
                      onChange={(event) =>
                        update((draft) => {
                          draft.milestones.kinds = event.target.checked
                            ? [...draft.milestones.kinds, kind.key]
                            : draft.milestones.kinds.filter((entry) => entry !== kind.key);
                        })
                      }
                    />
                    {kind.label}
                  </label>
                  {on ? (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      #{index + 1}
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Raise priority of ${kind.label}`}
                        disabled={!canManage || index === 0}
                        onClick={() => update((draft) => moveItem(draft.milestones.kinds, index, -1))}
                      >
                        ↑
                      </Button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <FieldHint>
            A probation end date that passes is shown as “confirmation not recorded”, never as a confirmation.
            Document expiry milestones are not available: documents have no expiry dates yet.
          </FieldHint>
        </fieldset>
      </section>
    </div>
  );
}

/** Template applied over a draft: keeps labels and layouts the template does not describe. */
function mergeTemplate(current: EmploymentConfigDocument, template: EmploymentConfigDocument): EmploymentConfigDocument {
  const models = { ...template.models };
  for (const [code, layout] of Object.entries(current.models)) {
    if (!models[code]) models[code] = layout;
  }
  return { ...template, fieldLabels: current.fieldLabels, models };
}

function clamp(raw: string, min: number, max: number, fallback: number): number {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function moveItem<T>(list: T[], index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= list.length) return;
  const [item] = list.splice(index, 1);
  list.splice(target, 0, item);
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

function ModelRow({ model, editor }: { model: WorkspaceModel; editor: EditorProps }) {
  const { doc, update, canManage } = editor;
  const [editing, setEditing] = useState(false);
  const [, action, pending] = useConfigAction(updateEmploymentModel, (result) => {
    if (result.status === "success") setEditing(false);
  });
  const layout = doc.models[model.code];
  const enabled = layout?.enabled === true;
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-heading">
            {model.name}{" "}
            <span className="font-mono text-xs text-muted-foreground">{model.code}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {model.recordKind === "CONCURRENT" ? "Acting / concurrent (beside the substantive contract)" : "Contract-backed"} ·{" "}
            {model.hasEndDate ? "has an end date" : "open-ended"}
            {model.legacyContractType ? ` · contract type ${model.legacyContractType.replaceAll("_", " ").toLowerCase()}` : ""} ·{" "}
            {model.recordCount} record(s)
            {model.reviewCount ? ` · ${model.reviewCount} to review` : ""}
            {model.isActive ? "" : " · retired"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={enabled}
              disabled={!canManage || !model.isActive}
              onChange={(event) =>
                update((draft) => {
                  const existing = draft.models[model.code] ?? fallbackLayout(model.recordKind);
                  draft.models[model.code] = { ...existing, enabled: event.target.checked };
                })
              }
            />
            Offered for new records
          </label>
          {canManage ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing((value) => !value)}>
              {editing ? "Close" : "Rename"}
            </Button>
          ) : null}
        </div>
      </div>
      {editing ? (
        <form onSubmit={action} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-[1fr_2fr_auto_auto] md:items-end">
          <input type="hidden" name="modelId" value={model.id} />
          <div>
            <FieldLabel htmlFor={`model-name-${model.id}`}>Name</FieldLabel>
            <Input id={`model-name-${model.id}`} name="name" defaultValue={model.name} required maxLength={80} className="mt-2" />
          </div>
          <div>
            <FieldLabel htmlFor={`model-desc-${model.id}`}>Description</FieldLabel>
            <Input id={`model-desc-${model.id}`} name="description" defaultValue={model.description ?? ""} maxLength={300} className="mt-2" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isActive" defaultChecked={model.isActive} className="size-4" /> Active
            <input type="hidden" name="isActive" value="off" />
          </label>
          <span className="flex items-center gap-1">
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
            <RemoveRecordButton kind="employmentModel" id={model.id} name={model.name} iconOnly />
          </span>
        </form>
      ) : null}
    </li>
  );
}

function ModelsPanel(editor: EditorProps) {
  const { workspace, canManage } = editor;
  const [, createAction, creating] = useConfigAction(createEmploymentModel);
  const [kind, setKind] = useState<"CONTRACT" | "CONCURRENT">("CONTRACT");
  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-[0.9375rem] font-semibold text-heading">Employment models</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The model is recorded on each employment record, separately from the organisation&apos;s operating model.
          Codes, record kinds and contract types never change once created, so existing records stay valid.
        </p>
        <ul className="mt-3 divide-y divide-border">
          {workspace.models.map((model) => (
            <ModelRow key={model.id} model={model} editor={editor} />
          ))}
        </ul>
      </section>
      {canManage ? (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h3 className="text-sm font-semibold text-heading">Add a model</h3>
          <form onSubmit={createAction} className="grid gap-4 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="new-model-name">Name</FieldLabel>
              <Input id="new-model-name" name="name" required maxLength={80} className="mt-2" placeholder="e.g. Secondment" />
            </div>
            <div>
              <FieldLabel htmlFor="new-model-code">Code</FieldLabel>
              <Input id="new-model-code" name="code" required maxLength={40} className="mt-2 font-mono uppercase" placeholder="e.g. SECONDMENT" pattern="[A-Za-z][A-Za-z0-9_]{1,39}" />
              <FieldHint>Permanent identifier.</FieldHint>
            </div>
            <div>
              <FieldLabel htmlFor="new-model-kind">Record kind</FieldLabel>
              <select id="new-model-kind" name="recordKind" className={cn(SELECT_CLASS, "mt-2")} value={kind} onChange={(event) => setKind(event.target.value === "CONCURRENT" ? "CONCURRENT" : "CONTRACT")}>
                <option value="CONTRACT">Contract-backed (paid by payroll from the contract)</option>
                <option value="CONCURRENT">Acting / concurrent (beside the substantive contract)</option>
              </select>
            </div>
            {kind === "CONTRACT" ? (
              <div>
                <FieldLabel htmlFor="new-model-legacy">Contract type written to the contract</FieldLabel>
                <select id="new-model-legacy" name="legacyContractType" className={cn(SELECT_CLASS, "mt-2")} defaultValue="OTHER">
                  {["FIXED_TERM", "PERMANENT", "TEMPORARY", "PART_TIME", "INTERNSHIP", "CONSULTANCY", "SECONDMENT", "OTHER"].map((value) => (
                    <option key={value} value={value}>
                      {value.replaceAll("_", " ").toLowerCase()}
                    </option>
                  ))}
                </select>
                <FieldHint>Keeps existing reports and rules working.</FieldHint>
              </div>
            ) : null}
            <div className="md:col-span-2">
              <FieldLabel htmlFor="new-model-description">Description</FieldLabel>
              <Textarea id="new-model-description" name="description" rows={2} maxLength={300} className="mt-2" />
            </div>
            {kind === "CONTRACT" ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="hasEndDate" defaultChecked className="size-4" /> Has a defined end date
              </label>
            ) : null}
            <div className="md:col-span-2">
              <Button type="submit" disabled={creating}>
                {creating ? "Adding…" : "Add model"}
              </Button>
              <FieldHint>A new model is offered only after you enable it in the draft and publish.</FieldHint>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

function HistoryPanel({ workspace, canManage }: { workspace: ConfigWorkspace; canManage: boolean }) {
  const [, restoreAction, restoring] = useConfigAction(restoreConfigVersion);
  if (workspace.versions.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing has been published yet. The built-in configuration is in force.</p>;
  }
  return (
    <ol className="divide-y divide-border">
      {workspace.versions.map((version) => (
        <li key={version.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm">
              <History className="size-4 text-muted-foreground" aria-hidden />
              <span className="font-medium text-heading">
                {version.versionNumber ? `Version ${version.versionNumber}` : "Discarded draft"}
              </span>
              <Badge variant={version.status === "PUBLISHED" ? "success" : "secondary"}>
                {version.status === "PUBLISHED" ? "In force" : version.status.toLowerCase()}
              </Badge>
              {version.changeClass ? <Badge variant="outline">{version.changeClass.toLowerCase()}</Badge> : null}
            </p>
            <span className="text-xs text-muted-foreground">
              {version.publishedAt ? formatDisplayDateTime(version.publishedAt) : formatDisplayDateTime(version.createdAt)}
              {version.publishedBy ? ` · ${version.publishedBy}` : ""}
            </span>
          </div>
          {version.note ? <p className="text-sm">{version.note}</p> : null}
          {version.changes.length ? (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">{version.changes.length} change(s)</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {version.changes.map((change, index) => (
                  <li key={index}>{change.text}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {canManage && version.versionNumber && version.status !== "PUBLISHED" ? (
            <form onSubmit={restoreAction}>
              <input type="hidden" name="versionNumber" value={version.versionNumber} />
              <Button type="submit" size="sm" variant="outline" disabled={restoring}>
                <RotateCcw />
                Load into draft
              </Button>
            </form>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

