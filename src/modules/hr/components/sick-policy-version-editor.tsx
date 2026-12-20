"use client";

import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CheckCircle2, CircleAlert, Plus, Save, Trash2, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  activateSickPolicyVersion,
  discardSickPolicyDraft,
  saveSickPolicyDraft,
  type SickPolicyState,
} from "@/src/modules/hr/actions/manage-sick-policies";
import type { SickPolicyOptions } from "@/src/modules/hr/data/get-sick-policies";
import { ExportSickPolicyButton } from "@/src/modules/hr/components/sick-policy-forms";
import { SICK_POLICY_REVIEW_SECTIONS } from "@/src/modules/hr/lib/sick-policy-file";
import {
  checkSickPolicyVersion,
  describeSickStage,
  enumLabel,
  exampleStageSplit,
  sameRankOverlaps,
  scopeCovers,
  SICK_POLICY_COUNTING_LABELS,
  SICK_POLICY_LIMITS,
  SICK_POLICY_MODEL_LABELS,
  SICK_POLICY_SCOPE_KINDS,
  SICK_POLICY_SCOPE_LABELS,
  type SickPolicyPerson,
  type SickPolicyScopeKind,
  type SickPolicyStageDraft,
  type SickPolicyVersionDraft,
  type SickPolicyVersionForCover,
} from "@/src/modules/hr/lib/sick-policy";

const idle: SickPolicyState = { status: "idle", message: "" };

const EMPLOYMENT_TYPES = ["PERMANENT", "CONTRACT", "TEMPORARY", "PART_TIME", "INTERN", "CONSULTANT"];
const CONTRACT_TYPES = ["PERMANENT", "FIXED_TERM", "TEMPORARY", "PART_TIME", "INTERNSHIP", "CONSULTANCY", "ACTING", "SECONDMENT", "OTHER"];

function scopeChoices(kind: SickPolicyScopeKind, options: SickPolicyOptions): { value: string; label: string }[] {
  switch (kind) {
    case "EMPLOYMENT_TYPE":
      return EMPLOYMENT_TYPES.map((value) => ({ value, label: enumLabel(value) }));
    case "CONTRACT_TYPE":
      return CONTRACT_TYPES.map((value) => ({ value, label: enumLabel(value) }));
    case "DEPARTMENT":
      return options.departments.map((row) => ({ value: row.id, label: row.name }));
    case "JOB_CLASSIFICATION":
      return options.jobClassifications.map((row) => ({ value: row.id, label: row.name }));
    case "LOCATION":
      return options.locations.map((row) => ({ value: row.id, label: row.name }));
    case "COLLECTIVE_AGREEMENT":
      return options.agreements.map((row) => ({ value: row.id, label: row.name }));
  }
}

function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`grid content-start gap-1.5 text-sm ${className ?? ""}`}>
      <span className="font-medium">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

function num(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

/**
 * Settings → Leave → Sick leave policies → one draft. Saves as a whole;
 * the check, who it covers and the worked example update as you type.
 */
export function SickPolicyVersionEditor({
  policyId,
  policyName,
  versionId,
  version,
  initial,
  origin = null,
  options,
  people,
  activated,
  today,
}: {
  policyId: string;
  policyName: string;
  versionId: string;
  version: number;
  initial: SickPolicyVersionDraft;
  /** Set for a draft from a template or file: each section is ticked as reviewed before activating. */
  origin?: string | null;
  options: SickPolicyOptions;
  people: SickPolicyPerson[];
  activated: SickPolicyVersionForCover[];
  today: string;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<SickPolicyVersionDraft>(initial);
  const [dirty, setDirty] = useState(false);
  const [exampleDays, setExampleDays] = useState("60");
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [scopeKind, setScopeKind] = useState<SickPolicyScopeKind>("EMPLOYMENT_TYPE");
  const [scopeValue, setScopeValue] = useState("");
  const [save, saving] = useToastAction(saveSickPolicyDraft, idle, () => {
    setDirty(false);
    router.refresh();
  });
  const [activate, activating] = useToastAction(activateSickPolicyVersion, idle, () => router.refresh());
  const [discard, discarding] = useToastAction(discardSickPolicyDraft, idle, () => router.refresh());
  const [confirm, dialog] = useConfirm();
  const busy = saving || activating || discarding;

  const update = (patch: Partial<SickPolicyVersionDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDirty(true);
  };
  const updateStage = (index: number, patch: Partial<SickPolicyStageDraft>) =>
    update({ stages: draft.stages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)) });

  const activeClasses = options.payClasses.filter((row) => row.isActive);
  const payClassName = new Map(options.payClasses.map((row) => [row.id, row.name]));
  const problems = checkSickPolicyVersion(draft, new Set(activeClasses.map((row) => row.id)));
  const covered = useMemo(() => people.filter((person) => scopeCovers(draft.scopes, person)), [people, draft.scopes]);
  const clashes = useMemo(
    () => sameRankOverlaps({ versionId, policyId, policyName, version, rank: draft.rank, effectiveFrom, scopes: draft.scopes }, activated, people),
    [versionId, policyId, policyName, version, draft.rank, draft.scopes, effectiveFrom, activated, people],
  );
  const usesStages = draft.model !== "DISCRETIONARY";
  const officer = draft.model !== "STRUCTURED";
  const scopeLabel = (kind: SickPolicyScopeKind, value: string) =>
    scopeChoices(kind, options).find((choice) => choice.value === value)?.label ?? "(removed)";
  const split = exampleStageSplit(draft.stages, Number(exampleDays) || 0);

  const saveDraft = () => {
    const data = new FormData();
    data.set("versionId", versionId);
    data.set("draft", JSON.stringify(draft));
    save(data);
  };

  return (
    <div className="space-y-6" data-testid="sick-policy-editor">
      {origin ? (
        <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm" data-testid="sick-policy-origin">
          <strong>{origin}.</strong> Check every setting against your own policy and fill in each empty number. Before activating, tick each section as reviewed.
        </p>
      ) : null}
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <h2 className="text-[0.9375rem] font-semibold text-heading">How it works</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Model">
            <select className={selectClass} value={draft.model} disabled={busy} onChange={(event) => update({ model: event.target.value as SickPolicyVersionDraft["model"] })} name="model">
              {Object.entries(SICK_POLICY_MODEL_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field label="Counting">
            <select className={selectClass} value={draft.counting} disabled={busy} onChange={(event) => update({ counting: event.target.value as SickPolicyVersionDraft["counting"] })} name="counting">
              {Object.entries(SICK_POLICY_COUNTING_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          {draft.counting === "CUMULATIVE" ? (
            <Field label="Window (months)" hint="Extended sick leave in this many months before counts together.">
              <Input inputMode="numeric" value={draft.windowMonths ?? ""} disabled={busy} onChange={(event) => update({ windowMonths: num(event.target.value) })} name="windowMonths" />
            </Field>
          ) : null}
          <Field label="Minimum service (months)" hint="Blank: from the first day.">
            <Input inputMode="numeric" value={draft.minimumServiceMonths ?? ""} disabled={busy} onChange={(event) => update({ minimumServiceMonths: num(event.target.value) })} name="minimumServiceMonths" />
          </Field>
          <Field label="Rank" hint="When two policies cover someone, the higher rank applies. Same-rank policies may not cover the same person.">
            <Input inputMode="numeric" value={Number.isNaN(draft.rank) ? "" : draft.rank} disabled={busy} onChange={(event) => update({ rank: Number(event.target.value || 0) })} name="rank" />
          </Field>
          <div className="grid content-start gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={draft.officerMayChange} disabled={busy} onChange={(event) => update({ officerMayChange: event.target.checked })} />
              An authorised officer may change a stage for one person (with a reason)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={draft.allowsExceptions} disabled={busy} onChange={(event) => update({ allowsExceptions: event.target.checked })} />
              Exceptions allowed (recorded and audited)
            </label>
          </div>
        </div>
        {officer ? (
          <div className="grid gap-4 border-t border-border pt-4 md:grid-cols-2">
            <Field label="Longest period an officer may set (days)" hint="Blank: no limit.">
              <Input inputMode="numeric" value={draft.maxPeriodDays ?? ""} disabled={busy} onChange={(event) => update({ maxPeriodDays: num(event.target.value) })} name="maxPeriodDays" />
            </Field>
            <fieldset className="grid content-start gap-1.5 text-sm">
              <legend className="mb-1.5 font-medium">Pay classes an officer may choose</legend>
              {activeClasses.map((row) => (
                <label key={row.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4"
                    disabled={busy}
                    checked={draft.allowedPayClassIds.includes(row.id)}
                    onChange={(event) =>
                      update({ allowedPayClassIds: event.target.checked ? [...draft.allowedPayClassIds, row.id] : draft.allowedPayClassIds.filter((id) => id !== row.id) })
                    }
                  />
                  {row.name}
                </label>
              ))}
              <span className="text-xs text-muted-foreground">None ticked: any switched-on pay class.</span>
            </fieldset>
          </div>
        ) : null}
      </section>

      {usesStages ? (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="sick-policy-stages">
          <div>
            <h2 className="text-[0.9375rem] font-semibold text-heading">Stages</h2>
            <p className="text-sm text-muted-foreground">They start once the ordinary sick leave is used up, in this order.</p>
          </div>
          <ol className="space-y-3">
            {draft.stages.map((stage, index) => (
              <li key={index} className="space-y-3 rounded-lg border border-border p-3" data-testid="sick-policy-stage">
                <div className="flex flex-wrap items-end gap-3">
                  <span className="flex h-9 items-center text-sm font-semibold">{index + 1}.</span>
                  <Field label="Name (optional)" className="w-40">
                    <Input value={stage.name ?? ""} maxLength={80} disabled={busy} onChange={(event) => updateStage(index, { name: event.target.value || null })} aria-label={`Stage ${index + 1} name`} />
                  </Field>
                  <Field label="Length" className="w-20">
                    <Input inputMode="decimal" value={Number.isNaN(stage.length) ? "" : stage.length} disabled={busy} onChange={(event) => updateStage(index, { length: Number(event.target.value) })} aria-label={`Stage ${index + 1} length`} />
                  </Field>
                  <Field label="Unit">
                    <select
                      className={selectClass}
                      disabled={busy}
                      value={stage.unit === "DAYS" ? `DAYS:${stage.dayBasis}` : stage.unit}
                      aria-label={`Stage ${index + 1} unit`}
                      onChange={(event) => {
                        const [unit, basis] = event.target.value.split(":") as [SickPolicyStageDraft["unit"], SickPolicyStageDraft["dayBasis"] | undefined];
                        updateStage(index, { unit, dayBasis: basis ?? "CALENDAR" });
                      }}
                    >
                      <option value="DAYS:WORKING">working days</option>
                      <option value="DAYS:CALENDAR">calendar days</option>
                      <option value="WEEKS">weeks</option>
                      <option value="MONTHS">months</option>
                    </select>
                  </Field>
                  <Field label="Pay">
                    <select className={selectClass} disabled={busy} value={stage.payClassId} aria-label={`Stage ${index + 1} pay`} onChange={(event) => updateStage(index, { payClassId: event.target.value })}>
                      <option value="">Choose…</option>
                      {options.payClasses.filter((row) => row.isActive || row.id === stage.payClassId).map((row) => (
                        <option key={row.id} value={row.id}>{row.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Review every (days)" className="w-32">
                    <Input inputMode="numeric" value={stage.reviewEveryDays ?? ""} disabled={busy} onChange={(event) => updateStage(index, { reviewEveryDays: num(event.target.value) })} />
                  </Field>
                  <label className="flex h-9 items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" checked={stage.decisionNeeded} disabled={busy} onChange={(event) => updateStage(index, { decisionNeeded: event.target.checked })} />
                    Needs a decision
                  </label>
                  <div className="ml-auto flex gap-1">
                    <Button type="button" size="icon-sm" variant="ghost" aria-label="Move up" disabled={busy || index === 0} onClick={() => { const next = [...draft.stages]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; update({ stages: next }); }}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label="Move down" disabled={busy || index === draft.stages.length - 1} onClick={() => { const next = [...draft.stages]; [next[index + 1], next[index]] = [next[index]!, next[index + 1]!]; update({ stages: next }); }}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove stage ${index + 1}`} disabled={busy} onClick={() => update({ stages: draft.stages.filter((_, i) => i !== index) })}>
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                {options.documentKinds.some((kind) => kind.isActive) ? (
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="text-muted-foreground">Documents for this stage:</span>
                    {options.documentKinds.filter((kind) => kind.isActive || stage.documentKindIds.includes(kind.id)).map((kind) => (
                      <label key={kind.id} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          className="size-4"
                          disabled={busy}
                          checked={stage.documentKindIds.includes(kind.id)}
                          onChange={(event) =>
                            updateStage(index, { documentKindIds: event.target.checked ? [...stage.documentKindIds, kind.id] : stage.documentKindIds.filter((id) => id !== kind.id) })
                          }
                        />
                        {kind.name}
                      </label>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || draft.stages.length >= SICK_POLICY_LIMITS.stages}
            onClick={() =>
              update({
                stages: [
                  ...draft.stages,
                  { name: null, length: 30, unit: "DAYS", dayBasis: "WORKING", payClassId: activeClasses[0]?.id ?? "", decisionNeeded: true, reviewEveryDays: null, documentKindIds: [] },
                ],
              })
            }
          >
            <Plus />
            Add stage
          </Button>
        </section>
      ) : null}

      <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="sick-policy-scopes">
        <div>
          <h2 className="text-[0.9375rem] font-semibold text-heading">Who it covers</h2>
          <p className="text-sm text-muted-foreground">
            Nothing chosen: everyone. Several of one kind: any of them. Different kinds: all of them.
          </p>
        </div>
        {draft.scopes.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {draft.scopes.map((scope) => (
              <li key={`${scope.kind}:${scope.value}`} className="flex items-center gap-1 rounded-full border border-border px-3 py-1 text-sm">
                <span className="text-muted-foreground">{SICK_POLICY_SCOPE_LABELS[scope.kind]}:</span> {scopeLabel(scope.kind, scope.value)}
                <button
                  type="button"
                  className="ml-1 rounded-full p-0.5 hover:bg-muted"
                  aria-label={`Remove ${scopeLabel(scope.kind, scope.value)}`}
                  disabled={busy}
                  onClick={() => update({ scopes: draft.scopes.filter((other) => other !== scope) })}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Kind">
            <select className={selectClass} value={scopeKind} disabled={busy} onChange={(event) => { setScopeKind(event.target.value as SickPolicyScopeKind); setScopeValue(""); }} aria-label="Scope kind">
              {SICK_POLICY_SCOPE_KINDS.map((kind) => (
                <option key={kind} value={kind}>{SICK_POLICY_SCOPE_LABELS[kind]}</option>
              ))}
            </select>
          </Field>
          <Field label="Value">
            <select className={selectClass} value={scopeValue} disabled={busy} onChange={(event) => setScopeValue(event.target.value)} aria-label="Scope value">
              <option value="">Choose…</option>
              {scopeChoices(scopeKind, options)
                .filter((choice) => !draft.scopes.some((scope) => scope.kind === scopeKind && scope.value === choice.value))
                .map((choice) => (
                  <option key={choice.value} value={choice.value}>{choice.label}</option>
                ))}
            </select>
          </Field>
          <Button type="button" size="sm" variant="outline" disabled={busy || !scopeValue} onClick={() => { update({ scopes: [...draft.scopes, { kind: scopeKind, value: scopeValue }] }); setScopeValue(""); }}>
            <Plus />
            Add
          </Button>
        </div>
        <p className="text-sm" data-testid="sick-policy-covered">
          Covers <strong>{covered.length}</strong> of {people.length} people with a live contract today
          {covered.length > 0 && covered.length <= 12 ? `: ${covered.map((person) => person.name).join(", ")}.` : "."}
        </p>
      </section>

      <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="sick-policy-check">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Check and activate</h2>
        {usesStages && draft.stages.length > 0 ? (
          <div className="space-y-2 text-sm">
            <label className="flex flex-wrap items-center gap-2">
              Worked example: someone off sick
              <Input inputMode="numeric" value={exampleDays} onChange={(event) => setExampleDays(event.target.value)} className="h-8 w-20" aria-label="Example days" />
              days after the ordinary sick leave is used up.
            </label>
            <ol className="list-decimal space-y-1 pl-5" data-testid="sick-policy-example">
              {split.map((part) => (
                <li key={part.stageIndex}>
                  {part.days} day{part.days === 1 ? "" : "s"} in {draft.stages[part.stageIndex]!.name || `stage ${part.stageIndex + 1}`} —{" "}
                  {describeSickStage(draft.stages[part.stageIndex]!, payClassName.get(draft.stages[part.stageIndex]!.payClassId) ?? "no pay class")}
                </li>
              ))}
            </ol>
            {split.leftOver ? <p className="text-warning-ink">{split.leftOver} days are past the last stage; the policy says nothing about them.</p> : null}
            <p className="text-xs text-muted-foreground">Weeks count as 7 days and months as 30 in this example.</p>
          </div>
        ) : null}
        {problems.length === 0 && clashes.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-success">
            <CheckCircle2 className="size-4" /> Ready to activate.
          </p>
        ) : (
          <ul className="space-y-1 text-sm text-destructive" data-testid="sick-policy-problems">
            {problems.map((problem) => (
              <li key={problem} className="flex gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0" />{problem}</li>
            ))}
            {clashes.map((clash) => (
              <li key={clash.policyName} className="flex gap-2">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                Same rank as &quot;{clash.policyName}&quot;, which also covers {clash.people.slice(0, 5).join(", ")}{clash.people.length > 5 ? ` and ${clash.people.length - 5} more` : ""}.
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button type="button" size="sm" disabled={busy || !dirty} onClick={saveDraft}>
            <Save />
            Save draft
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (!(await confirm({ title: `Discard version ${version}?`, description: "The draft is kept in the history as discarded.", confirmLabel: "Discard", tone: "destructive" }))) return;
              const data = new FormData();
              data.set("versionId", versionId);
              discard(data);
            }}
          >
            Discard draft
          </Button>
          {dirty ? <span className="text-sm text-muted-foreground">Unsaved changes. Save before activating.</span> : <ExportSickPolicyButton versionId={versionId} label="Download draft as a file" />}
        </div>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            activate(new FormData(event.currentTarget));
          }}
          data-testid="sick-policy-activate"
        >
          <input type="hidden" name="versionId" value={versionId} />
          <Field label="Starts on">
            <Input type="date" name="effectiveFrom" min={today} value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} disabled={busy || dirty} required />
          </Field>
          <Field label="What changed (optional)" className="min-w-48 flex-1">
            <Input name="changeNote" maxLength={500} disabled={busy || dirty} />
          </Field>
          {origin ? (
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="sick-policy-review-sections">
              <legend className="sr-only">Sections reviewed</legend>
              {SICK_POLICY_REVIEW_SECTIONS.map((section) => (
                <label key={section.key} className="flex h-9 items-center gap-2">
                  <input type="checkbox" name={section.key} className="size-4" disabled={busy || dirty} required />
                  {section.label} reviewed
                </label>
              ))}
            </fieldset>
          ) : (
            <label className="flex h-9 items-center gap-2 text-sm">
              <input type="checkbox" name="reviewed" className="size-4" disabled={busy || dirty} required />
              I have checked the stages, who it covers and the example
            </label>
          )}
          <Button type="submit" size="sm" disabled={busy || dirty || problems.length > 0 || clashes.length > 0}>
            Activate version {version}
          </Button>
        </form>
      </section>
      {dialog}
    </div>
  );
}
