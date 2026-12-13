"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { saveGovernanceSettings } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import { FALLBACK_STEPS, type FallbackStep, type GovernancePolicy } from "@/src/modules/governance/lib/model";

export const STEP_LABEL: Record<FallbackStep, string> = { PRIMARY: "The officer themselves", TEMPORARY: "Temporary signing authority", ALTERNATE: "Standing alternate", EQUIVALENT: "Manager at the same level", SUPERIOR: "Next officer up the line" };

export function PolicyForm({ policy, canEdit }: { policy: GovernancePolicy; canEdit: boolean }) {
  const [p, set] = useState(policy);
  const change = useChange();
  const move = (i: number, by: number) => { const next = [...p.fallback]; [next[i], next[i + by]] = [next[i + by]!, next[i]!]; set({ ...p, fallback: next }); };
  const check = (key: "requireExplicitAuthority" | "superiorsHoldAuthority" | "returnToPrimary" | "coverageBeforeFinalApproval" | "enforceStaffing", label: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={p[key]} onChange={(e) => set({ ...p, [key]: e.target.checked })} /><span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span></label>
  );
  return (
    <fieldset disabled={!canEdit || change.pending} className="grid gap-5 lg:grid-cols-2">
      <CalmCard title="When the officer cannot sign">
        <p className="mb-3 text-sm text-muted-foreground">Tried in this order. If nobody can sign, the request is held and an officer is alerted. It is never approved by itself.</p>
        <ol className="space-y-2">{p.fallback.map((s, i) => <li key={s} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"><span className="w-5 tabular-nums text-muted-foreground">{i + 1}</span><span className="flex-1">{STEP_LABEL[s]}</span>{s !== "PRIMARY" ? <><Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${STEP_LABEL[s]} up`} disabled={i <= 1} onClick={() => move(i, -1)}><ArrowUp /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${STEP_LABEL[s]} down`} disabled={i === p.fallback.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button><Button type="button" size="sm" variant="ghost" onClick={() => set({ ...p, fallback: p.fallback.filter((x) => x !== s) })}>Remove</Button></> : null}</li>)}</ol>
        <div className="mt-3 flex flex-wrap gap-2">{FALLBACK_STEPS.filter((s) => !p.fallback.includes(s)).map((s) => <Button key={s} type="button" size="sm" variant="outline" onClick={() => set({ ...p, fallback: [...p.fallback, s] })}>Add {STEP_LABEL[s].toLowerCase()}</Button>)}</div>
      </CalmCard>
      <CalmCard title="Who may sign"><div className="space-y-4">
        {check("requireExplicitAuthority", "Officers need a listed signing authority", "Being the manager on the route is then not enough on its own.")}
        {check("superiorsHoldAuthority", "Superiors hold the authority of those below them", "When a request moves up the line, the superior may sign without a separate authority.")}
        {check("returnToPrimary", "Give requests back when the officer returns", "Only if the person covering has not signed yet.")}
      </div></CalmCard>
      <CalmCard title="Repeats and changes"><div className="space-y-4 text-sm">
        <div><label htmlFor="dup" className="block font-medium">When one person has two stages</label><select id="dup" className="mt-1.5 w-full" value={p.duplicateOfficer} onChange={(e) => set({ ...p, duplicateOfficer: e.target.value as GovernancePolicy["duplicateOfficer"] })}><option value="CONSOLIDATE">Use their first signature for both</option><option value="SEPARATE">Ask them to sign each stage</option><option value="DIFFERENT_OFFICER">Find a different officer for the second</option><option value="HOLD">Hold it for someone to decide</option></select></div>
        <div><label htmlFor="open" className="block font-medium">Open requests when the structure changes</label><select id="open" className="mt-1.5 w-full" value={p.pendingOnChange} onChange={(e) => set({ ...p, pendingOnChange: e.target.value as GovernancePolicy["pendingOnChange"] })}><option value="RECALCULATE">Move to the new officer</option><option value="RETAIN">Stay with the old officer while they can sign</option><option value="MANUAL">Flag them for someone to review</option></select></div>
      </div></CalmCard>
      <CalmCard title="Leave"><div className="space-y-4">
        {check("coverageBeforeFinalApproval", "Arrange signing cover before an officer's leave is approved", "The last approval waits until someone can sign for them.")}
        <div className="text-sm"><label htmlFor="max-away" className="block font-medium">Most people away at once in a department</label><Input id="max-away" type="number" min={1} className="mt-1.5 w-28" value={p.maxSimultaneousAbsences ?? ""} onChange={(e) => set({ ...p, maxSimultaneousAbsences: e.target.value ? Number(e.target.value) : null })} /><p className="mt-1 text-xs text-muted-foreground">Blank means no limit. The minimum at work is set on each department.</p></div>
        {check("enforceStaffing", "Refuse approval when a limit is broken", "When off, the officer is only warned.")}
      </div></CalmCard>
      {canEdit ? <div className="flex items-center gap-3 lg:col-span-2"><Button type="button" onClick={() => change.run(() => saveGovernanceSettings(p))}>{change.pending ? "Saving…" : "Save policy"}</Button>{change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}</div> : null}
    </fieldset>
  );
}
