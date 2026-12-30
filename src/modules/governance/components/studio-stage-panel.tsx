"use client";

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConditionEditor } from "@/src/modules/governance/components/condition-editor";
import { ActionOptions, KindOptions } from "@/src/modules/governance/components/kind-options";
import { STEP_LABEL } from "@/src/modules/governance/components/policy-form";
import type { StudioData } from "@/src/modules/governance/data/studio";
import { stagesAfter } from "@/src/modules/governance/lib/graph";
import { connect, disconnect, updateLink } from "@/src/modules/governance/lib/graph-edit";
import { ACTION_LABEL, END, FALLBACK_STEPS, isHumanAction, mayReject, mayReturn, ONLY_SUBJECT_ACTIONS, START, SUBJECT_ACTIONS, type Stage, type StageAction, type StageSelector, type WorkflowGraph } from "@/src/modules/governance/lib/model";

type Options = StudioData["options"];
export type Mode = "quick" | "custom" | "advanced";

const KINDS: { kind: StageSelector["kind"]; label: string; modes: (Mode | "tell")[] }[] = [
  { kind: "RELATIONSHIP", label: "The person they report to, or above", modes: ["quick", "custom", "advanced", "tell"] },
  { kind: "DEPARTMENT_HEAD", label: "Department head", modes: ["quick", "custom", "advanced", "tell"] },
  { kind: "SENIOR", label: "The senior manager on their line", modes: ["quick", "custom", "advanced", "tell"] },
  { kind: "BETWEEN", label: "Everyone between their supervisor and the approver", modes: ["tell"] },
  { kind: "POSITION", label: "A position", modes: ["quick", "custom", "advanced", "tell"] },
  { kind: "CAPABILITY", label: "Anyone with a permission", modes: ["quick", "custom", "advanced", "tell"] },
  { kind: "GROUP", label: "A group or committee", modes: ["custom", "advanced", "tell"] },
  { kind: "EMPLOYEE", label: "One named employee", modes: ["custom", "advanced", "tell"] },
  { kind: "USER", label: "A user account", modes: ["custom", "advanced", "tell"] },
  { kind: "AUTHORITY", label: "First officer up the line with signing authority", modes: ["advanced"] },
  { kind: "CHAIN", label: "First available in a list of positions", modes: ["advanced"] },
];
const blank = (kind: StageSelector["kind"], o: Options): StageSelector => {
  switch (kind) {
    case "RELATIONSHIP": return { kind, contextCode: null, level: 1 };
    case "AUTHORITY": return { kind, contextCode: null };
    case "DEPARTMENT_HEAD": return { kind };
    case "SENIOR": case "BETWEEN": return { kind };
    case "SUBJECT": return { kind };
    case "POSITION": return { kind, positionId: o.positions[0]?.id ?? "" };
    case "EMPLOYEE": return { kind, employeeId: "" };
    case "USER": return { kind, userId: o.users[0]?.id ?? "" };
    case "GROUP": return { kind, groupId: o.groups[0]?.id ?? "" };
    case "CAPABILITY": return { kind, capabilityCode: "leave.manage" };
    case "CHAIN": return { kind, positionIds: o.positions[0] ? [o.positions[0].id] : [] };
  }
};

/** Plain words for who a stage goes to, before any employee is chosen. */
export function selectorText(s: StageSelector, o: Options): string {
  const ctx = (code: string | null) => (code ? `${o.contexts.find((c) => c.code === code)?.name ?? code} officer` : "Officer for this request");
  switch (s.kind) {
    case "RELATIONSHIP": return `${ctx(s.contextCode)}${s.level > 1 ? `, ${s.level - 1} level${s.level > 2 ? "s" : ""} up` : ""}`;
    case "AUTHORITY": return "First officer up the line with signing authority";
    case "DEPARTMENT_HEAD": return "Department head";
    case "SENIOR": return "Senior manager";
    case "BETWEEN": return "Everyone in between";
    case "SUBJECT": return "The employee";
    case "POSITION": return o.positions.find((p) => p.id === s.positionId)?.name ?? "Choose a position";
    case "EMPLOYEE": return "A named employee";
    case "USER": return o.users.find((u) => u.id === s.userId)?.name ?? "Choose an account";
    case "GROUP": return o.groups.find((g) => g.id === s.groupId)?.name ?? "Choose a group";
    case "CAPABILITY": return `Anyone with "${o.permissions.find((p) => p.id === s.capabilityCode)?.name ?? s.capabilityCode}"`;
    case "CHAIN": return s.positionIds.map((id) => o.positions.find((p) => p.id === id)?.name).filter(Boolean).join(", then ") || "Choose positions";
  }
}

export function SelectorFields({ selector, options, employees, mode, idPrefix, label = "Officer", action, onChange }: { selector: StageSelector; options: Options; employees: StudioData["employees"]; mode: Mode | "tell"; idPrefix: string; label?: string; /** Decides whether the employee may be chosen. */ action?: StageAction; onChange: (s: StageSelector) => void }) {
  const pick = (label: string, value: string, list: { id: string; name: string }[], set: (id: string) => void) => <select aria-label={label} className="mt-2 w-full" value={value} onChange={(e) => set(e.target.value)}><option value="" disabled>Choose</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>;
  return (
    <div>
      <label htmlFor={`${idPrefix}-who`} className="font-medium">{label}</label>
      <select id={`${idPrefix}-who`} className="mt-1.5 w-full" value={selector.kind} onChange={(e) => onChange(blank(e.target.value as StageSelector["kind"], options))}>{action && ONLY_SUBJECT_ACTIONS.has(action) && selector.kind === "SUBJECT" ? null : KINDS.filter((k) => k.modes.includes(mode) || k.kind === selector.kind).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}{selector.kind === "SUBJECT" || (action && SUBJECT_ACTIONS.has(action)) ? <option value="SUBJECT">The employee themselves</option> : null}</select>
      {selector.kind === "RELATIONSHIP" ? (
        <div className="mt-2 grid gap-2">
          <select aria-label="Relationship" className="w-full min-w-0" value={selector.contextCode ?? ""} onChange={(e) => onChange({ ...selector, contextCode: e.target.value || null })}><option value="">The request&apos;s own type</option><KindOptions kinds={options.contexts} /></select>
          <select aria-label="Level" className="w-full min-w-0" value={selector.level} onChange={(e) => onChange({ ...selector, level: Number(e.target.value) })}><option value={1}>That officer</option>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n - 1} level{n > 2 ? "s" : ""} above</option>)}</select>
        </div>
      ) : null}
      {selector.kind === "POSITION" ? pick("Position", selector.positionId, options.positions, (positionId) => onChange({ ...selector, positionId })) : null}
      {selector.kind === "USER" ? pick("User account", selector.userId, options.users, (userId) => onChange({ ...selector, userId })) : null}
      {selector.kind === "EMPLOYEE" ? pick("Employee", selector.employeeId, employees, (employeeId) => onChange({ ...selector, employeeId })) : null}
      {selector.kind === "GROUP" ? (options.groups.length ? pick("Group", selector.groupId, options.groups, (groupId) => onChange({ ...selector, groupId })) : <p className="mt-2 text-xs text-warning-ink">Add a group under Authority first.</p>) : null}
      {selector.kind === "CAPABILITY" ? pick("Permission", selector.capabilityCode, options.permissions, (capabilityCode) => onChange({ ...selector, capabilityCode })) : null}
      {selector.kind === "CHAIN" ? (
        <div className="mt-2 space-y-1.5">
          {selector.positionIds.map((id, i) => <div key={`${id}${i}`} className="flex gap-1.5"><select aria-label={`Position ${i + 1}`} className="min-w-0 flex-1" value={id} onChange={(e) => onChange({ ...selector, positionIds: selector.positionIds.map((x, j) => (j === i ? e.target.value : x)) })}>{options.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><Button type="button" size="icon-sm" variant="ghost" aria-label="Remove position" onClick={() => onChange({ ...selector, positionIds: selector.positionIds.filter((_, j) => j !== i) })}><Trash2 /></Button></div>)}
          <Button type="button" size="sm" variant="outline" onClick={() => onChange({ ...selector, positionIds: [...selector.positionIds, options.positions.find((p) => !selector.positionIds.includes(p.id))?.id ?? ""].filter(Boolean) })}><Plus />Add position</Button>
        </div>
      ) : null}
    </div>
  );
}


/** Other people told when the stage is done. */
function AlsoTell({ selectors, options, employees, label, hint, onChange }: { selectors: StageSelector[]; options: Options; employees: StudioData["employees"]; label: string; hint: string; onChange: (s: StageSelector[]) => void }) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="font-medium">{label}</legend>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {selectors.map((s, i) => (
        <div key={i} className="flex items-start gap-1.5 rounded-lg border border-border p-2">
          <div className="min-w-0 flex-1"><SelectorFields selector={s} options={options} employees={employees} mode="tell" idPrefix={`tell-${i}`} label="Who" onChange={(next) => onChange(selectors.map((x, j) => (j === i ? next : x)))} /></div>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Do not tell them" onClick={() => onChange(selectors.filter((_, j) => j !== i))}><Trash2 /></Button>
        </div>
      ))}
      {selectors.length < 10 ? <Button type="button" size="sm" variant="outline" onClick={() => onChange([...selectors, { kind: "RELATIONSHIP", contextCode: null, level: 1 }])}><Plus />Tell someone</Button> : null}
    </fieldset>
  );
}

/** A new action keeps its officer, unless only the employee can do it or they no longer may. */
export function changeAction(stage: Stage, action: StageAction): Partial<Stage> {
  if (ONLY_SUBJECT_ACTIONS.has(action)) return { action, selector: { kind: "SUBJECT" } };
  return stage.selector.kind === "SUBJECT" && !SUBJECT_ACTIONS.has(action) ? { action, selector: { kind: "RELATIONSHIP", contextCode: null, level: 1 } } : { action };
}

function actionNote(stage: Stage): string | null {
  if (stage.action === "APPROVE") return null;
  if (stage.action === "NOTIFY") return "A notice is sent. The request does not wait.";
  if (stage.selector.kind === "SUBJECT") return "The employee does this themselves. It is never an approval.";
  return "This is not an approval. The record will say so.";
}

/** Every way this stage can end, in the words the officer sees. */
export function outcomesOf(stage: Stage, name: (key: string) => string): string[] {
  if (!isHumanAction(stage.action)) return ["The notice is sent and the request goes on."];
  return [
    `${ACTION_LABEL[stage.action]}: the request goes on.`,
    ...(mayReject(stage.action) ? ["Reject: the request ends."] : []),
    ...(mayReturn(stage.selector) ? ["Return for correction: it goes back to the employee."] : []),
    ...(stage.sendBackTo?.length ? [`Send back: to ${stage.sendBackTo.map(name).join(" or ")}.`] : []),
    ...(stage.escalateAfterHours && stage.selector.kind !== "SUBJECT" ? [`No answer in ${stage.escalateAfterHours} hours: the next officer is asked.`] : []),
    stage.mandatory ? "Nobody can sign: the request is held." : "Nobody can sign: the stage is passed over.",
  ];
}

export function StagePanel({ graph, stage, index, total, data, mode, disabled, issues, onGraph, onStage, onStep, onRemove, children }: { graph: WorkflowGraph; stage: Stage; index: number; total: number; data: StudioData; mode: Mode; disabled: boolean; issues: string[]; onGraph: (g: WorkflowGraph) => void; onStage: (c: Partial<Stage>) => void; onStep: (by: -1 | 1) => void; onRemove: () => void; children?: React.ReactNode }) {
  const o = data.options;
  const human = stage.action !== "NOTIFY", own = stage.selector.kind === "SUBJECT";
  const earlier = graph.stages.filter((s) => s.key !== stage.key && isHumanAction(s.action) && stagesAfter(graph, s.key).has(stage.key));
  const back = stage.sendBackTo ?? [];
  const extra = (label: string, hint: string, key: "needsNote" | "needsDocument" | "privateNotes" | "waitForOfficer") => <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={stage[key] === true} onChange={(e) => onStage({ [key]: e.target.checked || undefined })} /><span>{label}<span className="block text-xs text-muted-foreground">{hint}</span></span></label>;
  const order = stage.fallback ?? o.fallback;
  const name = (key: string) => (key === END ? "Finish" : key === START ? "Start" : (graph.stages.find((s) => s.key === key)?.name ?? key));
  const several = stage.selector.kind === "GROUP" || stage.selector.kind === "POSITION";
  const out = graph.transitions.filter((t) => t.from === stage.key);
  return (
    <section aria-label="Stage" className="space-y-4 text-sm" data-testid="stage-panel">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-heading">Stage {index + 1} · {ACTION_LABEL[stage.action]}</h2><div className="flex"><Button type="button" size="icon-sm" variant="ghost" aria-label="Previous stage" disabled={index === 0} onClick={() => onStep(-1)}><ChevronLeft /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label="Next stage" disabled={index >= total - 1} onClick={() => onStep(1)}><ChevronRight /></Button></div></div>
      {issues.map((m) => <p key={m} role="alert" className="rounded-lg border border-destructive/40 bg-destructive-bg p-2 text-destructive">{m}</p>)}
      <fieldset disabled={disabled} className="min-w-0 space-y-4">
        <div><label htmlFor="stage-name" className="block font-medium">Name</label><Input id="stage-name" className="mt-1.5" maxLength={120} value={stage.name} onChange={(e) => onStage({ name: e.target.value })} /></div>
        <div><label htmlFor="stage-action" className="block font-medium">Action</label><select id="stage-action" className="mt-1.5 w-full" value={stage.action} onChange={(e) => onStage(changeAction(stage, e.target.value as StageAction))}><ActionOptions /></select>{actionNote(stage) ? <p className="mt-1 text-xs text-muted-foreground">{actionNote(stage)}</p> : null}</div>
        {human ? <SelectorFields selector={stage.selector} options={o} employees={data.employees} mode={mode} idPrefix="stage" action={stage.action} onChange={(selector) => onStage({ selector })} /> : null}
        {human ? (
          <>
            {several ? <div><label htmlFor="stage-count" className="block font-medium">How many must sign</label><div className="mt-1.5 flex gap-2"><select id="stage-count" className="flex-1" value={stage.decision.mode} onChange={(e) => onStage({ decision: e.target.value === "MINIMUM" ? { mode: "MINIMUM", count: 2 } : { mode: e.target.value as "ANY" | "ALL" } })}><option value="ANY">Any one of them</option><option value="ALL">All of them</option><option value="MINIMUM">At least this many</option></select>{stage.decision.mode === "MINIMUM" ? <Input aria-label="Number who must sign" type="number" min={1} className="w-20" value={stage.decision.count ?? 2} onChange={(e) => onStage({ decision: { mode: "MINIMUM", count: Number(e.target.value) } })} /> : null}</div></div> : null}
            {mode !== "quick" && !own ? (
              <div>
                <p className="font-medium">If they cannot sign</p>
                <p className="mt-1.5 rounded-lg border border-border px-3 py-2">{order.filter((s) => s !== "PRIMARY").map((s) => STEP_LABEL[s]).join(" → ") || "Hold the request"}</p>
                {mode === "advanced" ? (
                  stage.fallback ? (
                    <div className="mt-2 space-y-1">
                      {stage.fallback.map((s, i) => <div key={s} className="flex items-center gap-1"><span className="flex-1">{STEP_LABEL[s]}</span>{s !== "PRIMARY" ? <><Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${STEP_LABEL[s]} up`} disabled={i <= 1} onClick={() => { const n = [...stage.fallback!]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; onStage({ fallback: n }); }}><ArrowUp /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${STEP_LABEL[s]} down`} disabled={i === stage.fallback!.length - 1} onClick={() => { const n = [...stage.fallback!]; [n[i + 1], n[i]] = [n[i]!, n[i + 1]!]; onStage({ fallback: n }); }}><ArrowDown /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${STEP_LABEL[s]}`} onClick={() => onStage({ fallback: stage.fallback!.filter((x) => x !== s) })}><Trash2 /></Button></> : null}</div>)}
                      <div className="flex flex-wrap gap-1.5">{FALLBACK_STEPS.filter((s) => !stage.fallback!.includes(s)).map((s) => <Button key={s} type="button" size="sm" variant="outline" onClick={() => onStage({ fallback: [...stage.fallback!, s] })}>{STEP_LABEL[s]}</Button>)}</div>
                      <Button type="button" size="sm" variant="ghost" onClick={() => onStage({ fallback: null })}>Use the organisation&apos;s order</Button>
                    </div>
                  ) : <Button type="button" size="sm" variant="ghost" onClick={() => onStage({ fallback: [...o.fallback] })}>Set a different order here</Button>
                ) : null}
              </div>
            ) : null}
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={stage.mandatory} onChange={(e) => onStage({ mandatory: e.target.checked })} /><span>Must be signed<span className="block text-xs text-muted-foreground">If nobody can sign, the request is held. When off, the stage is passed over and the record says so.</span></span></label>
            {mode === "advanced" && !own ? <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={stage.independent} onChange={(e) => onStage({ independent: e.target.checked })} /><span>Independent<span className="block text-xs text-muted-foreground">The officer may have no other part in the request.</span></span></label> : null}
            {mode !== "quick" ? <div className="grid grid-cols-2 gap-3"><div><label htmlFor="stage-remind" className="block font-medium">Remind after (hours)</label><Input id="stage-remind" type="number" min={1} className="mt-1.5" value={stage.reminderAfterHours ?? ""} onChange={(e) => onStage({ reminderAfterHours: e.target.value ? Number(e.target.value) : null })} /></div>{own ? null : <div><label htmlFor="stage-up" className="block font-medium">Move on after (hours)</label><Input id="stage-up" type="number" min={1} className="mt-1.5" value={stage.escalateAfterHours ?? ""} onChange={(e) => onStage({ escalateAfterHours: e.target.value ? Number(e.target.value) : null })} /></div>}</div> : null}
            {mode !== "quick" ? <label className="flex items-center gap-2"><input type="checkbox" checked={stage.notifyEmployee} onChange={(e) => onStage({ notifyEmployee: e.target.checked })} />Tell the employee when this stage is done</label> : null}
            {mode !== "quick" ? (
              <>
                {extra("Needs a note", "They have to write something before they can finish.", "needsNote")}
                {extra("Needs a supporting document", "It cannot be finished until one is on the request. Used for leave.", "needsDocument")}
                {own ? null : extra("Wait for the usual officer", "It stays with them while they are away on leave. Nobody covers it.", "waitForOfficer")}
                {extra("Notes are private", "Only the officers and the people who manage these requests read them. In an appraisal, the employee does not see who did this stage either. A rejection or a return still gives the employee its reason.", "privateNotes")}
                <fieldset className="min-w-0 space-y-1.5">
                  <legend className="font-medium">May send it back to</legend>
                  <p className="text-xs text-muted-foreground">{earlier.length ? "That stage and everything after it is done again. What was signed before stays on the record." : "There is no earlier stage. It can always be returned to the employee for correction."}</p>
                  {earlier.map((s) => <label key={s.key} className="flex items-center gap-2"><input type="checkbox" checked={back.includes(s.key)} onChange={(e) => { const next = e.target.checked ? [...back, s.key] : back.filter((k) => k !== s.key); onStage({ sendBackTo: next.length ? next : undefined }); }} />{s.name}</label>)}
                </fieldset>
              </>
            ) : null}
          </>
        ) : null}
        {mode !== "quick" || !human ? <AlsoTell selectors={stage.alsoTell ?? []} options={o} employees={data.employees} label={human ? "Also tell, when it is done" : "Who is told"} hint={human ? "They are only told. They get no part in the request." : "The employee is always told. Add anyone else."} onChange={(list) => onStage({ alsoTell: list.length ? list : undefined })} /> : null}
        {mode !== "quick" ? <ConditionEditor key={stage.key} label="Only when" hint={stage.condition ? "When this is not true, the stage is left out." : undefined} condition={stage.condition} fields={o.fields} onChange={(condition) => onStage({ condition })} /> : null}
        {mode === "advanced" ? (
          <fieldset className="min-w-0 space-y-2">
            <legend className="font-medium">Goes on to</legend>
            {out.length > 1 ? <p className="text-xs text-muted-foreground">Every way whose condition is true is taken. The one marked for the rest is taken only when none is.</p> : null}
            {out.map((t) => (
              <div key={t.to} className="space-y-2 rounded-lg border border-border p-2">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{name(t.to)}</span><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove the way to ${name(t.to)}`} disabled={out.length === 1} onClick={() => onGraph(disconnect(graph, t))}><Trash2 /></Button></div>
                {out.length > 1 ? <label className="flex items-center gap-2"><input type="checkbox" checked={t.otherwise} onChange={(e) => onGraph(updateLink(graph, t, { otherwise: e.target.checked, condition: e.target.checked ? null : t.condition }))} />When no other way applies</label> : null}
                {t.otherwise ? null : <ConditionEditor label="Taken when" condition={t.condition} fields={o.fields} onChange={(condition) => onGraph(updateLink(graph, t, { condition }))} />}
              </div>
            ))}
            <select aria-label="Add a way on" className="w-full" value="" onChange={(e) => { if (e.target.value) onGraph(connect(graph, stage.key, e.target.value)); }}><option value="">Add a way on to</option>{[...graph.stages.map((s) => s.key), END].filter((k) => k !== stage.key && !out.some((t) => t.to === k)).map((k) => <option key={k} value={k}>{name(k)}</option>)}</select>
          </fieldset>
        ) : null}
        <div className="space-y-1.5"><h3 className="font-medium">What can happen here</h3><ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground" data-testid="stage-outcomes">{outcomesOf(stage, name).map((t) => <li key={t}>{t}</li>)}</ul></div>
        <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={onRemove}><Trash2 />Remove stage</Button>
      </fieldset>
      {children}
    </section>
  );
}
