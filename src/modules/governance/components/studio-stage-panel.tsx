"use client";

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { STEP_LABEL } from "@/src/modules/governance/components/policy-form";
import type { StudioData } from "@/src/modules/governance/data/studio";
import { connect, disconnect, updateLink } from "@/src/modules/governance/lib/graph-edit";
import { ACTION_LABEL, END, FALLBACK_STEPS, START, STAGE_ACTIONS, type Condition, type ConditionTest, type Stage, type StageAction, type StageSelector, type WorkflowGraph } from "@/src/modules/governance/lib/model";

type Options = StudioData["options"];
export type Mode = "quick" | "custom" | "advanced";

const KINDS: { kind: StageSelector["kind"]; label: string; modes: Mode[] }[] = [
  { kind: "RELATIONSHIP", label: "Officer by relationship", modes: ["quick", "custom", "advanced"] },
  { kind: "DEPARTMENT_HEAD", label: "Department head", modes: ["quick", "custom", "advanced"] },
  { kind: "POSITION", label: "A position", modes: ["quick", "custom", "advanced"] },
  { kind: "CAPABILITY", label: "Anyone with a permission", modes: ["quick", "custom", "advanced"] },
  { kind: "GROUP", label: "A group or committee", modes: ["custom", "advanced"] },
  { kind: "EMPLOYEE", label: "An employee", modes: ["custom", "advanced"] },
  { kind: "USER", label: "A user account", modes: ["custom", "advanced"] },
  { kind: "AUTHORITY", label: "First officer up the line with signing authority", modes: ["advanced"] },
  { kind: "CHAIN", label: "First available in a list of positions", modes: ["advanced"] },
];
const blank = (kind: StageSelector["kind"], o: Options): StageSelector => {
  switch (kind) {
    case "RELATIONSHIP": return { kind, contextCode: null, level: 1 };
    case "AUTHORITY": return { kind, contextCode: null };
    case "DEPARTMENT_HEAD": return { kind };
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
    case "POSITION": return o.positions.find((p) => p.id === s.positionId)?.name ?? "Choose a position";
    case "EMPLOYEE": return "A named employee";
    case "USER": return o.users.find((u) => u.id === s.userId)?.name ?? "Choose an account";
    case "GROUP": return o.groups.find((g) => g.id === s.groupId)?.name ?? "Choose a group";
    case "CAPABILITY": return `Anyone with "${o.permissions.find((p) => p.id === s.capabilityCode)?.name ?? s.capabilityCode}"`;
    case "CHAIN": return s.positionIds.map((id) => o.positions.find((p) => p.id === id)?.name).filter(Boolean).join(", then ") || "Choose positions";
  }
}

export function SelectorFields({ selector, options, employees, mode, idPrefix, onChange }: { selector: StageSelector; options: Options; employees: StudioData["employees"]; mode: Mode; idPrefix: string; onChange: (s: StageSelector) => void }) {
  const pick = (label: string, value: string, list: { id: string; name: string }[], set: (id: string) => void) => <select aria-label={label} className="mt-2 w-full" value={value} onChange={(e) => set(e.target.value)}><option value="" disabled>Choose</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>;
  return (
    <div>
      <label htmlFor={`${idPrefix}-who`} className="font-medium">Officer</label>
      <select id={`${idPrefix}-who`} className="mt-1.5 w-full" value={selector.kind} onChange={(e) => onChange(blank(e.target.value as StageSelector["kind"], options))}>{KINDS.filter((k) => k.modes.includes(mode) || k.kind === selector.kind).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
      {selector.kind === "RELATIONSHIP" ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <select aria-label="Relationship" value={selector.contextCode ?? ""} onChange={(e) => onChange({ ...selector, contextCode: e.target.value || null })}><option value="">The request&apos;s own type</option>{options.contexts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
          <select aria-label="Level" value={selector.level} onChange={(e) => onChange({ ...selector, level: Number(e.target.value) })}><option value={1}>That officer</option>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n - 1} level{n > 2 ? "s" : ""} above</option>)}</select>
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

const OPS = { eq: "is", ne: "is not", gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most", in: "is one of" } as const;

export function ConditionEditor({ condition, options, label, onChange }: { condition: Condition | null; options: Options; label: string; onChange: (c: Condition | null) => void }) {
  const tests = condition?.tests ?? [];
  const set = (next: ConditionTest[]) => onChange(next.length ? { match: condition?.match ?? "ALL", tests: next } : null);
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">{label}</legend>
      {tests.length > 1 ? <select aria-label="Match" value={condition!.match} onChange={(e) => onChange({ match: e.target.value as Condition["match"], tests })}><option value="ALL">All of these are true</option><option value="ANY">Any of these is true</option></select> : null}
      {tests.map((t, i) => {
        const field = options.fields.find((f) => f.field === t.field) ?? options.fields[0]!;
        const put = (c: Partial<ConditionTest>) => set(tests.map((x, j) => (j === i ? { ...x, ...c } : x)));
        const ops = field.type === "number" ? (["gt", "gte", "lt", "lte", "eq"] as const) : (["eq", "ne"] as const);
        return (
          <div key={i} className="space-y-1.5 rounded-lg border border-border p-2">
            <div className="flex gap-1.5"><select aria-label="Fact" className="min-w-0 flex-1" value={t.field} onChange={(e) => { const f = options.fields.find((x) => x.field === e.target.value)!; put({ field: f.field, op: f.type === "number" ? "gt" : "eq", value: f.type === "number" ? 5 : f.type === "yesno" ? true : (f.options?.[0]?.value ?? "") }); }}>{options.fields.map((f) => <option key={f.field} value={f.field}>{f.label}</option>)}</select><Button type="button" size="icon-sm" variant="ghost" aria-label="Remove condition" onClick={() => set(tests.filter((_, j) => j !== i))}><Trash2 /></Button></div>
            <div className="grid grid-cols-2 gap-1.5">
              <select aria-label="Compare" value={t.op} onChange={(e) => put({ op: e.target.value as ConditionTest["op"] })}>{ops.map((o) => <option key={o} value={o}>{OPS[o]}</option>)}</select>
              {field.type === "number" ? <Input aria-label="Value" type="number" value={String(t.value ?? "")} onChange={(e) => put({ value: Number(e.target.value) })} /> : field.type === "yesno" ? <select aria-label="Value" value={t.value ? "yes" : "no"} onChange={(e) => put({ value: e.target.value === "yes" })}><option value="yes">Yes</option><option value="no">No</option></select> : field.options ? <select aria-label="Value" value={String(t.value)} onChange={(e) => put({ value: e.target.value })}>{field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select> : <Input aria-label="Value" value={String(t.value ?? "")} onChange={(e) => put({ value: e.target.value })} />}
            </div>
          </div>
        );
      })}
      <Button type="button" size="sm" variant="outline" onClick={() => set([...tests, { field: "days", op: "gt", value: 5 }])}><Plus />Add condition</Button>
    </fieldset>
  );
}

export function StagePanel({ graph, stage, index, total, data, mode, disabled, issues, onGraph, onStage, onStep, onRemove, children }: { graph: WorkflowGraph; stage: Stage; index: number; total: number; data: StudioData; mode: Mode; disabled: boolean; issues: string[]; onGraph: (g: WorkflowGraph) => void; onStage: (c: Partial<Stage>) => void; onStep: (by: -1 | 1) => void; onRemove: () => void; children?: React.ReactNode }) {
  const o = data.options;
  const human = stage.action !== "NOTIFY";
  const order = stage.fallback ?? o.fallback;
  const name = (key: string) => (key === END ? "Finish" : key === START ? "Start" : (graph.stages.find((s) => s.key === key)?.name ?? key));
  const several = stage.selector.kind === "GROUP" || stage.selector.kind === "POSITION";
  const out = graph.transitions.filter((t) => t.from === stage.key);
  return (
    <section aria-label="Stage" className="space-y-4 text-sm" data-testid="stage-panel">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-heading">Stage {index + 1} · {ACTION_LABEL[stage.action]}</h2><div className="flex"><Button type="button" size="icon-sm" variant="ghost" aria-label="Previous stage" disabled={index === 0} onClick={() => onStep(-1)}><ChevronLeft /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label="Next stage" disabled={index >= total - 1} onClick={() => onStep(1)}><ChevronRight /></Button></div></div>
      {issues.map((m) => <p key={m} role="alert" className="rounded-lg border border-destructive/40 bg-destructive-bg p-2 text-destructive">{m}</p>)}
      <fieldset disabled={disabled} className="space-y-4">
        <div><label htmlFor="stage-name" className="block font-medium">Name</label><Input id="stage-name" className="mt-1.5" maxLength={120} value={stage.name} onChange={(e) => onStage({ name: e.target.value })} /></div>
        <div><label htmlFor="stage-action" className="block font-medium">Action</label><select id="stage-action" className="mt-1.5 w-full" value={stage.action} onChange={(e) => onStage({ action: e.target.value as StageAction })}>{STAGE_ACTIONS.map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}</select>{stage.action !== "APPROVE" ? <p className="mt-1 text-xs text-muted-foreground">{human ? "This is not an approval. The record will say so." : "A notice is sent. The request does not wait."}</p> : null}</div>
        <SelectorFields selector={stage.selector} options={o} employees={data.employees} mode={mode} idPrefix="stage" onChange={(selector) => onStage({ selector })} />
        {human ? (
          <>
            {several ? <div><label htmlFor="stage-count" className="block font-medium">How many must sign</label><div className="mt-1.5 flex gap-2"><select id="stage-count" className="flex-1" value={stage.decision.mode} onChange={(e) => onStage({ decision: e.target.value === "MINIMUM" ? { mode: "MINIMUM", count: 2 } : { mode: e.target.value as "ANY" | "ALL" } })}><option value="ANY">Any one of them</option><option value="ALL">All of them</option><option value="MINIMUM">At least this many</option></select>{stage.decision.mode === "MINIMUM" ? <Input aria-label="Number who must sign" type="number" min={1} className="w-20" value={stage.decision.count ?? 2} onChange={(e) => onStage({ decision: { mode: "MINIMUM", count: Number(e.target.value) } })} /> : null}</div></div> : null}
            {mode !== "quick" ? (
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
            {mode === "advanced" ? <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={stage.independent} onChange={(e) => onStage({ independent: e.target.checked })} /><span>Independent<span className="block text-xs text-muted-foreground">The officer may have no other part in the request.</span></span></label> : null}
            {mode !== "quick" ? <div className="grid grid-cols-2 gap-3"><div><label htmlFor="stage-remind" className="block font-medium">Remind after (hours)</label><Input id="stage-remind" type="number" min={1} className="mt-1.5" value={stage.reminderAfterHours ?? ""} onChange={(e) => onStage({ reminderAfterHours: e.target.value ? Number(e.target.value) : null })} /></div><div><label htmlFor="stage-up" className="block font-medium">Move on after (hours)</label><Input id="stage-up" type="number" min={1} className="mt-1.5" value={stage.escalateAfterHours ?? ""} onChange={(e) => onStage({ escalateAfterHours: e.target.value ? Number(e.target.value) : null })} /></div></div> : null}
            {mode !== "quick" ? <label className="flex items-center gap-2"><input type="checkbox" checked={stage.notifyEmployee} onChange={(e) => onStage({ notifyEmployee: e.target.checked })} />Tell the employee when this stage is done</label> : null}
          </>
        ) : null}
        {mode !== "quick" ? <ConditionEditor label="Only when" condition={stage.condition} options={o} onChange={(condition) => onStage({ condition })} /> : null}
        {mode === "advanced" ? (
          <fieldset className="space-y-2">
            <legend className="font-medium">Goes on to</legend>
            {out.map((t) => (
              <div key={t.to} className="space-y-2 rounded-lg border border-border p-2">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{name(t.to)}</span><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove the way to ${name(t.to)}`} disabled={out.length === 1} onClick={() => onGraph(disconnect(graph, t))}><Trash2 /></Button></div>
                {out.length > 1 ? <label className="flex items-center gap-2"><input type="checkbox" checked={t.otherwise} onChange={(e) => onGraph(updateLink(graph, t, { otherwise: e.target.checked, condition: e.target.checked ? null : t.condition }))} />When no other way applies</label> : null}
                {t.otherwise ? null : <ConditionEditor label="Taken when" condition={t.condition} options={o} onChange={(condition) => onGraph(updateLink(graph, t, { condition }))} />}
              </div>
            ))}
            <select aria-label="Add a way on" value="" onChange={(e) => { if (e.target.value) onGraph(connect(graph, stage.key, e.target.value)); }}><option value="">Add a way on to</option>{[...graph.stages.map((s) => s.key), END].filter((k) => k !== stage.key && !out.some((t) => t.to === k)).map((k) => <option key={k} value={k}>{name(k)}</option>)}</select>
          </fieldset>
        ) : null}
        <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={onRemove}><Trash2 />Remove stage</Button>
      </fieldset>
      {children}
    </section>
  );
}
