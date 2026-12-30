"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { previewPolicyChange, savePolicyChange } from "@/src/modules/governance/actions/policies";
import { useChange } from "@/src/modules/governance/components/use-change";
import { managersInText, managersName } from "@/src/modules/governance/lib/authority";
import { EMPTY_SENTENCE, MAX_SENTENCE_STEPS, sentenceText, VERB_LABEL, type Place, type Sentence, type SentenceStep, type SentenceVerb } from "@/src/modules/governance/lib/sentence";
import type { PolicyPage, PolicyPreview } from "@/src/modules/governance/services/policies";

const value = (p: Place) => (p.kind === "POSITION" ? `POSITION:${p.positionId}` : p.kind === "PERMISSION" ? `PERMISSION:${p.code}` : p.kind);
const place = (v: string): Place => (v.startsWith("POSITION:") ? { kind: "POSITION", positionId: v.slice(9) } : v.startsWith("PERMISSION:") ? { kind: "PERMISSION", code: v.slice(11) } : { kind: v as "SUPERVISOR" });
const days = (v: string) => (v.trim() && Number(v) > 0 ? Math.min(60, Math.round(Number(v))) : null);

/** One policy, written as a sentence, with what it means for each person beside it. */
export function PolicyEditor({ page, canEdit }: { page: PolicyPage; canEdit: boolean }) {
  const [s, set] = useState<Sentence>(page.sentence ?? EMPTY_SENTENCE);
  const [touched, setTouched] = useState(false);
  const [note, setNote] = useState("");
  const [seen, setSeen] = useState<{ of: Sentence; result: PolicyPreview } | null>(null);
  const change = useChange();
  const latest = useRef<Sentence>(s);
  const edit = (next: Sentence) => { latest.current = next; set(next); setTouched(true); change.clear(); };
  const step = (i: number, over: Partial<SentenceStep>) => edit({ ...s, steps: s.steps.map((x, n) => (n === i ? { ...x, ...over } : x)) });
  const move = (i: number, by: number) => { const steps = [...s.steps]; [steps[i], steps[i + by]] = [steps[i + by]!, steps[i]!]; edit({ ...s, steps }); };

  // Who it reaches is worked out as it is written, never by guessing here.
  useEffect(() => {
    if (!touched) return;
    const timer = setTimeout(() => {
      previewPolicyChange(page.kind, s)
        .then((result) => { if (latest.current === s) setSeen({ of: s, result }); })
        .catch(() => { if (latest.current === s) setSeen({ of: s, result: { error: "It could not be worked out. Check your connection.", text: "", people: [], refusal: null, waiting: 0 } }); });
    }, 350);
    return () => clearTimeout(timer);
  }, [s, touched, page.kind]);

  const org = { positions: { get: (id: string) => { const p = page.positions.find((x) => x.id === id); return p ? { title: p.name } : undefined; } } };
  const fresh = touched ? (seen?.of === s ? seen.result : null) : null;
  const rows = (fresh && !fresh.error ? fresh.people : page.people.map((p) => ({ ...p, name: page.names[p.employeeId] ?? "", changed: false })))
    .slice().sort((a, b) => Number(a.state === "OK") - Number(b.state === "OK") || Number(b.changed) - Number(a.changed) || a.name.localeCompare(b.name));
  const changed = rows.filter((r) => r.changed).length, stuck = rows.filter((r) => r.state !== "OK").length;
  const blocked = page.unpublished === "DRAFT" || page.unpublished === "SUBMITTED";
  const verbs: SentenceVerb[] = ["ACKNOWLEDGE", "RECOMMEND", "APPROVE"];

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-testid="policy-editor">
      <div className="space-y-5">
        <CalmCard title="The policy">
          <p className="mb-4 rounded-lg bg-tint px-4 py-3 text-base font-medium text-heading" aria-live="polite" data-testid="policy-sentence">{sentenceText(s, org)}</p>
          {blocked ? <p className="mb-4 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink">{page.unpublished === "DRAFT" ? "There is an unpublished draft of this policy in Workflow Studio. Publish it or discard it there before you change it here." : "A change to this policy is waiting for someone to check it."} <Link className="font-medium underline underline-offset-2" href={`/governance/studio/${page.workflowId}`}>Open it</Link></p> : null}
          <fieldset disabled={!canEdit || change.pending || blocked} className="space-y-4 text-sm">
            <ol className="space-y-3">
              {s.steps.map((x, i) => (
                <li key={i} className="rounded-lg border border-border p-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                    <label className="block space-y-1.5 sm:col-span-2"><span className="block font-medium">{i ? "Then" : "First"}</span>
                      <select className="w-full" value={value(x.who)} onChange={(e) => step(i, { who: place(e.target.value) })}>
                        <optgroup label="Found for each person">
                          <option value="SUPERVISOR">Their direct supervisor</option>
                          <option value="NEXT_UP">The next person above the supervisor</option>
                          <option value="SENIOR">The senior manager on their line</option>
                          <option value="HEAD">Their department head</option>
                        </optgroup>
                        <optgroup label="The same for everyone">
                          {[...new Set([page.managers, ...(x.who.kind === "PERMISSION" ? [x.who.code] : [])])].map((c) => <option key={c} value={`PERMISSION:${c}`}>{managersName(c) ?? `Anyone with ${c}`}</option>)}
                          {page.positions.map((p) => <option key={p.id} value={`POSITION:${p.id}`}>{p.name}{p.holder ? `, ${p.holder}` : ", vacant"}</option>)}
                        </optgroup>
                      </select></label>
                    <label className="block space-y-1.5"><span className="block font-medium">Does what</span>
                      <select className="w-full" value={x.verb} onChange={(e) => step(i, { verb: e.target.value as SentenceVerb })}>{verbs.map((v) => <option key={v} value={v}>{VERB_LABEL[v][0]!.toUpperCase() + VERB_LABEL[v].slice(1)}</option>)}</select></label>
                    <div className="flex gap-1">
                      <Button type="button" size="icon-sm" variant="ghost" disabled={i === 0} aria-label={`Move step ${i + 1} up`} onClick={() => move(i, -1)}><ArrowUp /></Button>
                      <Button type="button" size="icon-sm" variant="ghost" disabled={i === s.steps.length - 1} aria-label={`Move step ${i + 1} down`} onClick={() => move(i, 1)}><ArrowDown /></Button>
                      <Button type="button" size="icon-sm" variant="ghost" disabled={s.steps.length === 1} aria-label={`Remove step ${i + 1}`} onClick={() => edit({ ...s, steps: s.steps.filter((_, n) => n !== i) })}><Trash2 /></Button>
                    </div>
                  </div>
                  <label className="mt-3 flex flex-wrap items-center gap-2 text-muted-foreground">No answer after
                    <Input type="number" min={1} max={60} className="w-20" value={x.moveOnDays ?? ""} placeholder="never" onChange={(e) => step(i, { moveOnDays: days(e.target.value) })} />
                    {x.verb === "ACKNOWLEDGE" ? "days: go on to the next step" : "days: go to the next person up"}</label>
                </li>
              ))}
            </ol>
            {s.steps.length < MAX_SENTENCE_STEPS ? <Button type="button" size="sm" variant="outline" onClick={() => edit({ ...s, steps: [...s.steps, { key: null, verb: "APPROVE", who: { kind: "PERMISSION", code: page.managers }, moveOnDays: null }] })}><Plus />Add a step</Button> : null}
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={s.tellBetween} onChange={(e) => edit({ ...s, tellBetween: e.target.checked })} /><span><span className="block font-medium">Tell everyone in between</span><span className="block text-muted-foreground">Supervisors between the first person and the approver see the request. They do not have to do anything.</span></span></label>
            <label className="flex flex-wrap items-center gap-2">Remind after <Input type="number" min={1} max={60} className="w-20" value={s.reminderDays ?? ""} placeholder="never" onChange={(e) => edit({ ...s, reminderDays: days(e.target.value) })} /> days without an answer</label>
            <p className="text-muted-foreground">Once it is approved, the employee and {managersInText(page.managers) ?? "the people who manage it"} are told automatically.</p>
          </fieldset>
          {canEdit && !blocked ? (
            <div className="mt-5 space-y-3 border-t border-border pt-4 text-sm">
              <label className="block space-y-1.5"><span className="block font-medium">Why it is changing (optional)</span><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>
              {fresh?.error ? <p role="alert" className="text-destructive">{fresh.error}</p> : null}
              {fresh?.refusal ? <p role="alert" className="text-destructive">{fresh.refusal} <Link href="/settings/approvals?tab=away" className="font-medium underline underline-offset-2">Choose who decides when nobody is above someone</Link></p> : null}
              {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" disabled={change.pending || (touched ? !fresh || Boolean(fresh.error || fresh.refusal) : page.from !== "NONE")} onClick={() => change.run(() => savePolicyChange({ kind: page.kind, sentence: s, seen: page.seen, note }), () => { setTouched(false); setSeen(null); setNote(""); })}>{change.pending ? "Saving…" : page.needsReview ? "Send to be checked" : "Save and use now"}</Button>
                {touched && page.sentence ? <Button type="button" variant="ghost" onClick={() => { latest.current = page.sentence!; set(page.sentence!); setTouched(false); setSeen(null); change.clear(); }}>Undo my changes</Button> : null}
              </div>
              <p className="text-muted-foreground">New requests follow it from then on. Requests already open keep the route they started on{fresh?.waiting ? ` (${fresh.waiting} open now)` : ""}.</p>
            </div>
          ) : null}
        </CalmCard>
        {page.history.length ? (
          <CalmCard title="Earlier versions"><ul className="divide-y divide-border text-sm">{page.history.map((h) => <li key={h.version} className="py-2.5 first:pt-0 last:pb-0"><p>{h.text} {h.live ? <Badge variant="success">In use</Badge> : null}</p><p className="text-muted-foreground">Version {h.version}, {h.when}{h.by ? `, ${h.by}` : ""}</p></li>)}</ul></CalmCard>
        ) : null}
      </div>
      <CalmCard title="What it means for each person" meta={<span className="text-sm text-muted-foreground" aria-live="polite">{touched && !fresh ? "Working out…" : stuck ? `${rows.length - stuck} of ${rows.length} covered` : `All ${rows.length} covered`}{changed ? `, ${changed} changed` : ""}</span>}>
        <ul className="divide-y divide-border text-sm" data-testid="policy-people">
          {rows.map((r) => (
            <li key={r.employeeId} className="grid gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <span className="font-medium">{r.name}{r.changed ? <Badge variant="info" className="ml-2">Changed</Badge> : null}{r.exception ? <Badge className="ml-2" render={<Link href="/settings/approvals?tab=exceptions" />}>Exception</Badge> : null}</span>
              <span className={r.state === "OK" ? "text-muted-foreground" : "text-destructive"}>{r.text}</span>
            </li>
          ))}
        </ul>
      </CalmCard>
    </div>
  );
}
