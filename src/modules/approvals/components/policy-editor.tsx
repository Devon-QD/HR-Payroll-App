"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertOctagon, AlertTriangle, ArrowDown, ArrowUp, CalendarClock, FlaskConical, Plus, Rocket, Save, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  activatePolicyVersion,
  discardPolicyDraft,
  savePolicyDraft,
  simulatePolicyRoute,
  type PolicyFormState,
} from "@/src/modules/approvals/actions/manage-policy-versions";
import type { PolicyEditor as PolicyEditorData } from "@/src/modules/approvals/data/get-policy-editor";
import {
  ASSIGNEE_KIND_LABEL,
  ASSIGNEE_KINDS,
  checkConfig,
  compareConfigs,
  describeConfig,
  MAX_STEPS,
  POLICY_VERSION_STATUS_LABEL,
  sameConfig,
  type AssigneeKind,
  type PolicyConfig,
  type RouteStep,
} from "@/src/modules/approvals/lib/editable-policies";
import type { Simulation } from "@/src/modules/approvals/services/simulate-route";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: PolicyFormState = { status: "idle", message: "" };
const SELECT = "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm";
/** Name a step gets when its "Who" changes (the person can rename it). */
const DEFAULT_STEP_LABEL: Record<AssigneeKind, string | null> = {
  IMMEDIATE_SUPERVISOR: "Supervisor",
  REPORTING_LINE_MANAGER: "Next level up",
  POSITION: null,
  CAPABILITY: "HR verification",
};
// Shared status colours (src/lib/status-tone.ts): Draft grey, Scheduled blue, Active green.
const STATUS_BADGE = { DRAFT: "secondary", SCHEDULED: "info", ACTIVE: "success", SUPERSEDED: "secondary", DISCARDED: "outline" } as const;

function StepEditor({
  step,
  onChange,
  data,
  index,
  kinds = ASSIGNEE_KINDS,
}: {
  step: RouteStep;
  onChange: (next: RouteStep) => void;
  data: PolicyEditorData;
  index: number;
  /** Who a step may go to (payroll: permission or position only). */
  kinds?: readonly AssigneeKind[];
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
      <label className="text-xs font-medium text-muted-foreground">
        Who
        <select
          className={SELECT}
          value={step.assigneeKind}
          onChange={(e) => {
            const kind = e.target.value as AssigneeKind;
            onChange({ assigneeKind: kind, label: DEFAULT_STEP_LABEL[kind], capabilityCode: kind === "CAPABILITY" ? "leave.manage" : null });
          }}
          aria-label={`Step ${index + 1}: who`}
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {ASSIGNEE_KIND_LABEL[kind]}
            </option>
          ))}
        </select>
      </label>
      {step.assigneeKind === "POSITION" ? (
        <label className="text-xs font-medium text-muted-foreground">
          Position
          <select className={SELECT} value={step.positionId ?? ""} onChange={(e) => onChange({ ...step, positionId: e.target.value || null })} aria-label={`Step ${index + 1}: position`}>
            <option value="">Choose a position</option>
            {data.positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
                {p.department ? ` · ${p.department}` : ""}
                {p.holderName ? ` (${p.holderName})` : " (vacant)"}
              </option>
            ))}
          </select>
        </label>
      ) : step.assigneeKind === "CAPABILITY" ? (
        <label className="text-xs font-medium text-muted-foreground">
          Permission
          <select className={SELECT} value={step.capabilityCode ?? ""} onChange={(e) => onChange({ ...step, capabilityCode: e.target.value || null })} aria-label={`Step ${index + 1}: permission`}>
            <option value="">Choose a permission</option>
            {data.permissions.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} ({p.holders} {p.holders === 1 ? "person" : "people"})
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="self-end pb-2 text-xs text-muted-foreground">
          {step.assigneeKind === "IMMEDIATE_SUPERVISOR"
            ? "The person's own approval path: their backup when away, then the next person up."
            : "The level above the supervisor, skipping vacant seats."}
        </p>
      )}
      <label className="text-xs font-medium text-muted-foreground">
        Name on the route
        <Input value={step.label ?? ""} onChange={(e) => onChange({ ...step, label: e.target.value || null })} placeholder="e.g. HR verification" className="h-9" maxLength={60} />
      </label>
    </div>
  );
}

function RouteBuilder({ config, onChange, data }: { config: PolicyConfig; onChange: (next: PolicyConfig) => void; data: PolicyEditorData }) {
  if (config.type === "leave" || config.type === "requisition") {
    const setSteps = (steps: RouteStep[]) => onChange({ ...config, steps });
    return (
      <div className="space-y-3">
        {config.type === "requisition" ? (
          <p className="text-sm text-muted-foreground">Each step approves in turn. Nobody approves their own requisition: the route skips them.</p>
        ) : (
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">Approve or acknowledge</legend>
          {(["APPROVE", "ACKNOWLEDGE"] as const).map((kind) => (
            <label key={kind} className="flex items-center gap-2">
              <input type="radio" name="kind" checked={config.kind === kind} onChange={() => onChange({ ...config, kind })} className="size-4" />
              {kind === "APPROVE" ? "Needs approval (approved or rejected)" : "Acknowledged only (e.g. sick leave reported)"}
            </label>
          ))}
        </fieldset>
        )}
        <ol className="space-y-2" data-testid="policy-steps">
          {config.steps.map((step, i) => (
            <li key={i} className="space-y-2 rounded-lg border border-border bg-card p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-heading">Step {i + 1}</span>
                <span className="flex gap-1">
                  <Button type="button" size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => setSteps(config.steps.map((s, j) => (j === i - 1 ? config.steps[i]! : j === i ? config.steps[i - 1]! : s)))}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === config.steps.length - 1} onClick={() => setSteps(config.steps.map((s, j) => (j === i + 1 ? config.steps[i]! : j === i ? config.steps[i + 1]! : s)))}>
                    <ArrowDown />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove step" onClick={() => setSteps(config.steps.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </Button>
                </span>
              </div>
              <StepEditor step={step} index={i} data={data} onChange={(next) => setSteps(config.steps.map((s, j) => (j === i ? next : s)))} />
            </li>
          ))}
        </ol>
        <Button type="button" variant="outline" size="sm" disabled={config.steps.length >= MAX_STEPS} onClick={() =>
            setSteps([
              ...config.steps,
              config.type === "requisition"
                ? { assigneeKind: "CAPABILITY", capabilityCode: "registry.manage", label: "Registry" }
                : { assigneeKind: "CAPABILITY", capabilityCode: "leave.manage", label: "HR verification" },
            ])
          }>
          <Plus />
          Add step
        </Button>
      </div>
    );
  }
  if (config.type === "expense") {
    return (
      <div className="space-y-2 rounded-lg border border-border bg-card p-3">
        <p className="text-sm font-semibold text-heading">Approver</p>
        <StepEditor step={config.approver} index={0} data={data} onChange={(approver) => onChange({ ...config, approver })} />
        <p className="text-xs text-muted-foreground">Then payroll adds the approved claim to a draft pay run (fixed).</p>
      </div>
    );
  }
  if (config.type === "appraisal") {
    const keep = (next: RouteStep, previous: RouteStep) =>
      next.assigneeKind === "CAPABILITY" && !next.capabilityCode ? { ...next, capabilityCode: previous.capabilityCode ?? "people.manage" } : next;
    return (
      <div className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm" data-testid="appraisal-route">
        <p className="text-xs text-muted-foreground">
          1. The employee and their supervisor rate (blind); the supervisor sets the final ratings. 2. The employee accepts or queries, and
          both sign (fixed).
        </p>
        <p className="font-semibold text-heading">3. HR review</p>
        <StepEditor step={config.hrReviewer} index={0} data={data} kinds={["CAPABILITY", "POSITION"]} onChange={(next) => onChange({ ...config, hrReviewer: keep(next, config.hrReviewer) })} />
        <p className="font-semibold text-heading">4. Final approval</p>
        <StepEditor step={config.finalApprover} index={1} data={data} kinds={["CAPABILITY", "POSITION"]} onChange={(next) => onChange({ ...config, finalApprover: keep(next, config.finalApprover) })} />
        <p className="text-xs text-muted-foreground">Once approved the appraisal is locked and a printable copy is on the employee file.</p>
      </div>
    );
  }
  if (config.type === "payroll") {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm" data-testid="payroll-route">
        <p className="text-xs text-muted-foreground">1. Payroll prepares (fixed).</p>
        <p className="font-semibold text-heading">2. Approver</p>
        <StepEditor
          step={config.approver}
          index={0}
          data={data}
          kinds={["CAPABILITY", "POSITION"]}
          onChange={(approver) =>
            onChange({ ...config, approver: approver.assigneeKind === "CAPABILITY" && !approver.capabilityCode ? { ...approver, capabilityCode: config.approver.capabilityCode } : approver })
          }
        />
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={config.separateFromPreparer}
            onChange={(e) => onChange({ ...config, separateFromPreparer: e.target.checked })}
            className="mt-0.5 size-4"
            data-testid="separate-from-preparer"
          />
          <span>
            Whoever prepared it can&apos;t approve it
            <span className="block text-xs text-muted-foreground">Recommended (maker-checker). The person who created, calculated or changed lines on it must ask someone else.</span>
          </span>
        </label>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm">
      <fieldset className="space-y-2">
        <legend className="font-semibold text-heading">Approval</legend>
        <label className="flex items-center gap-2">
          <input type="radio" checked={config.mode === "PEOPLE_MANAGE_AUTO"} onChange={() => onChange({ ...config, mode: "PEOPLE_MANAGE_AUTO" })} className="size-4" />
          Approved when HR submits it
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={config.mode === "FINAL_APPROVER_POSITION"} onChange={() => onChange({ ...config, mode: "FINAL_APPROVER_POSITION" })} className="size-4" />
          Waits for a final approver
        </label>
      </fieldset>
      {config.mode === "FINAL_APPROVER_POSITION" ? (
        <label className="block text-xs font-medium text-muted-foreground">
          Final approver position
          <select className={SELECT} value={config.finalApproverPositionId ?? ""} onChange={(e) => onChange({ ...config, finalApproverPositionId: e.target.value || null })}>
            <option value="">Choose a position</option>
            {data.positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
                {p.holderName ? ` (${p.holderName})` : " (vacant)"}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={config.requireDualSignature} onChange={(e) => onChange({ ...config, requireDualSignature: e.target.checked })} className="size-4" />
        The organisation signs too (after the employee)
      </label>
    </div>
  );
}

function Simulator({ data, config }: { data: PolicyEditorData; config: PolicyConfig }) {
  const [employeeId, setEmployeeId] = useState("");
  const [result, setResult] = useState<Simulation | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid="policy-simulator">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-heading">
        <FlaskConical className="size-4" aria-hidden />
        Test with a person
      </h2>
      <p className="text-xs text-muted-foreground">See who each step would go to for them today, using the route above. Nothing is saved.</p>
      <div className="flex gap-2">
        <select className={SELECT} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Employee to test with">
          <option value="">Choose an employee</option>
          {data.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          disabled={!employeeId || pending}
          onClick={() => startTransition(async () => setResult(await simulatePolicyRoute(data.process.key, JSON.stringify(config), employeeId)))}
        >
          {pending ? "Testing…" : "Test"}
        </Button>
      </div>
      {result ? (
        result.ok ? (
          <ol className="space-y-2 text-sm" data-testid="policy-simulation">
            {result.steps.map((s, i) => (
              <li key={i} className="rounded-lg bg-muted/40 px-3 py-2">
                <span className="block font-medium text-heading">{s.label}</span>
                <span className="block">{s.who}</span>
                {s.note ? <span className="block text-xs text-muted-foreground">{s.note}</span> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-destructive">{result.message}</p>
        )
      ) : null}
    </section>
  );
}

/** Route editor: change, check, save as a draft, then activate now or on a date. */
export function PolicyEditor({ data }: { data: PolicyEditorData }) {
  const router = useRouter();
  const active = data.versions.find((v) => v.status === "ACTIVE")?.config ?? data.live;
  const [config, setConfig] = useState<PolicyConfig>(data.draft?.config ?? active);
  const [note, setNote] = useState(data.draft?.changeNote ?? "");
  const [when, setWhen] = useState("now");
  const [save, saving] = useToastAction(savePolicyDraft, idle, () => router.refresh());
  const [activate, activating] = useToastAction(activatePolicyVersion, idle, () => router.refresh());
  const [discard, discarding] = useToastAction(discardPolicyDraft, idle, () => router.refresh());
  const check = checkConfig(config, data.facts);
  const changes = compareConfigs(active, config, data.facts);
  const unchangedFromActive = sameConfig(config, active);
  const draftSaved = Boolean(data.draft?.config && sameConfig(data.draft.config, config) && (data.draft.changeNote ?? "") === note);
  const [tomorrow] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <section className="space-y-3" aria-labelledby="route-heading">
          <h2 id="route-heading" className="text-[0.9375rem] font-semibold text-heading">
            {data.draft ? `Draft version ${data.draft.version}` : "Route"}
          </h2>
          {data.canEdit ? (
            <RouteBuilder config={config} onChange={setConfig} data={data} />
          ) : (
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {describeConfig(active, data.facts).map((line) => (
                <li key={line}>{line.replace(/^\d+\. /, "")}</li>
              ))}
            </ol>
          )}
        </section>

        {data.canEdit ? (
          <section className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid="policy-check">
            <h2 className="text-sm font-semibold text-heading">Check</h2>
            {check.errors.map((e) => (
              <p key={e} className="flex items-start gap-2 text-sm text-destructive">
                <AlertOctagon className="mt-0.5 size-4 shrink-0" aria-hidden />
                {e}
              </p>
            ))}
            {check.warnings.map((w) => (
              <p key={w} className="flex items-start gap-2 text-sm text-warning-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {w}
              </p>
            ))}
            {!check.errors.length && !check.warnings.length ? <p className="text-sm text-success">Ready: every step can be taken.</p> : null}
            <div className="space-y-1 border-t border-border pt-3 text-sm">
              <p className="text-xs font-medium text-muted-foreground">Compared with the active route</p>
              <ul className="list-disc space-y-0.5 pl-5" data-testid="policy-changes">
                {changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
            <label className="block text-xs font-medium text-muted-foreground">
              What changed and why
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. GM signs off vacation over 10 days" className="mt-1" />
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <form onSubmit={submitKeepingValues(save)}>
                <input type="hidden" name="processKey" value={data.process.key} />
                <input type="hidden" name="config" value={JSON.stringify(config)} />
                <input type="hidden" name="changeNote" value={note} />
                <Button type="submit" variant="outline" disabled={saving || unchangedFromActive || draftSaved} data-testid="save-policy-draft">
                  <Save />
                  {saving ? "Saving…" : draftSaved ? "Draft saved" : "Save draft"}
                </Button>
              </form>
              {data.draft && draftSaved ? (
                <>
                  <form onSubmit={submitKeepingValues(activate)} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="processKey" value={data.process.key} />
                    <input type="hidden" name="versionId" value={data.draft.id} />
                    <input type="hidden" name="when" value={when} />
                    <label className="text-xs font-medium text-muted-foreground">
                      Takes over
                      <select className={SELECT} value={when === "now" ? "now" : "date"} onChange={(e) => setWhen(e.target.value === "now" ? "now" : tomorrow)}>
                        <option value="now">Now</option>
                        <option value="date">On a date</option>
                      </select>
                    </label>
                    {when !== "now" ? <Input type="date" aria-label="Date it takes over" min={tomorrow} value={when} onChange={(e) => setWhen(e.target.value)} className="h-9 w-40" /> : null}
                    <Button type="submit" disabled={activating || check.errors.length > 0} data-testid="activate-policy">
                      {when === "now" ? <Rocket /> : <CalendarClock />}
                      {activating ? "Working…" : when === "now" ? "Activate" : "Schedule"}
                    </Button>
                  </form>
                  <form onSubmit={submitKeepingValues(discard)}>
                    <input type="hidden" name="processKey" value={data.process.key} />
                    <input type="hidden" name="versionId" value={data.draft.id} />
                    <Button type="submit" variant="ghost" disabled={discarding}>
                      Discard draft
                    </Button>
                  </form>
                </>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">Requests already in progress keep the route they started with; only new requests use a new version.</p>
          </section>
        ) : null}

        <section className="space-y-3" aria-labelledby="history-heading">
          <h2 id="history-heading" className="text-[0.9375rem] font-semibold text-heading">
            Versions
          </h2>
          <ol className="divide-y divide-border rounded-lg border border-border" data-testid="policy-versions">
            {data.versions.map((v, i) => {
              const previous = data.versions.slice(i + 1).find((p) => p.status === "ACTIVE" || p.status === "SUPERSEDED");
              return (
                <li key={v.id} className="space-y-1 px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-heading">Version {v.version}</span>
                    <Badge variant={STATUS_BADGE[v.status]}>{POLICY_VERSION_STATUS_LABEL[v.status]}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {v.status === "SCHEDULED" && v.effectiveFrom
                        ? `takes over ${formatDisplayDate(v.effectiveFrom)}`
                        : v.activatedAt
                          ? `active from ${formatDisplayDateTime(v.activatedAt)}${v.activatedByName ? ` by ${v.activatedByName}` : ""}`
                          : `saved ${formatDisplayDateTime(v.createdAt)}${v.createdByName ? ` by ${v.createdByName}` : ""}`}
                    </span>
                  </div>
                  {v.changeNote ? <p className="text-muted-foreground">{v.changeNote}</p> : null}
                  {v.config ? (
                    <p className="text-xs text-muted-foreground">
                      {previous?.config && v.status !== "DISCARDED" ? compareConfigs(previous.config, v.config, data.facts).join(" ") : describeConfig(v.config, data.facts).join(" → ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
            {data.versions.length === 0 ? <li className="px-3 py-2.5 text-sm text-muted-foreground">No versions yet. The route in use becomes version 1 when it is first edited.</li> : null}
          </ol>
        </section>
      </div>

      <aside className="space-y-4">
        <Simulator data={data} config={data.canEdit ? config : active} />
        {data.scheduled ? (
          <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm" data-testid="policy-scheduled">
            <p className="font-semibold text-heading">Version {data.scheduled.version} is scheduled</p>
            <p className="text-muted-foreground">It takes over on {formatDisplayDate(data.scheduled.effectiveFrom!)}.</p>
            {data.canEdit ? (
              <form onSubmit={submitKeepingValues(discard)}>
                <input type="hidden" name="processKey" value={data.process.key} />
                <input type="hidden" name="versionId" value={data.scheduled.id} />
                <Button type="submit" variant="ghost" size="sm" disabled={discarding}>
                  Cancel the schedule
                </Button>
              </form>
            ) : null}
          </section>
        ) : null}
      </aside>
    </div>
  );
}
