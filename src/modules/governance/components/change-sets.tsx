"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowRightLeft, Plus, Trash2, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/src/components/app/states/states";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { cancelChange, copyChange, decideChange, saveChangeDraft, submitChange } from "@/src/modules/governance/actions/change-sets";
import { ImpactDialog, ImpactReport } from "@/src/modules/governance/components/impact-dialog";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { ChangeSetView } from "@/src/modules/governance/data/change-sets";
import type { Workspace, WorkspacePosition } from "@/src/modules/governance/data/workspace";
import { seatName, type Line, type PlannedLine } from "@/src/modules/governance/lib/change-set";

const TONE = { DRAFT: "secondary", SUBMITTED: "warning", SCHEDULED: "info", APPLIED: "success", DECLINED: "secondary", CANCELLED: "secondary" } as const;

/** Reporting changes prepared together: drafts, ones to approve, scheduled ones and what has been done. */
export function ChangeSets({ workspace: w, sets, focus }: { workspace: Workspace; sets: ChangeSetView[]; focus: string | null }) {
  const change = useChange();
  const [starting, setStarting] = useState(false);
  const open = sets.filter((s) => s.status === "DRAFT" || s.status === "SUBMITTED" || s.status === "SCHEDULED");
  const closed = sets.filter((s) => !open.includes(s));
  return (
    <div className="space-y-5" data-testid="change-sets">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">Prepare changes to who positions report to, see the effect, and choose the day they start. {w.approveReportingChanges ? "Someone else has to approve them." : "Nothing moves before that day."}</p>
        {starting ? null : <Button type="button" onClick={() => { change.clear(); setStarting(true); }}><Plus />New draft</Button>}
      </div>
      {starting ? <CalmCard title="New draft"><DraftForm w={w} set={null} onSaved={() => setStarting(false)} onClose={() => setStarting(false)} /></CalmCard> : null}
      {!open.length && !starting ? <EmptyState icon={ArrowRightLeft} title="No changes are planned" description="Start a draft here, or move a card on the chart and add it to one." /> : null}
      {open.map((s) => <ChangeCard key={s.id} w={w} set={s} focused={s.id === focus} />)}
      {closed.length ? (
        <section className="space-y-3">
          <h2 className="font-semibold text-heading">Earlier changes</h2>
          {closed.map((s) => <Closed key={s.id} set={s} focused={s.id === focus} />)}
        </section>
      ) : null}
    </div>
  );
}

function useFocus(focused: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView({ block: "center" }); }, [focused]);
  return ref;
}

function Lines({ lines }: { lines: { position: string; before: string; after: string }[] }) {
  if (!lines.length) return <p className="text-muted-foreground">No positions yet.</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {lines.map((l) => (
        <li key={l.position} className="grid gap-x-4 gap-y-0.5 px-3 py-2 sm:grid-cols-[1fr_1.4fr]">
          <span className="font-medium">{l.position}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">{l.before}<ArrowRight className="size-3.5" aria-label="becomes" /><span className="text-foreground">{l.after}</span></span>
        </li>
      ))}
    </ul>
  );
}

function Facts({ set }: { set: ChangeSetView }) {
  return (
    <>
      {set.reason ? <p>{set.reason}</p> : null}
      {set.problem ? <p role="alert" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-warning-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{set.problem} It is tried again every 15 minutes. Cancel it if it is no longer wanted.</span></p> : null}
      {/* A closed one shows the names it was agreed with; positions can be renamed or deleted later. */}
      <Lines lines={set.status === "DRAFT" || !set.impact ? set.lines : set.impact.lines} />
      {set.impact && set.status !== "DRAFT" ? <div className="space-y-2"><h3 className="font-semibold text-heading">{set.status === "SUBMITTED" ? "What it would do" : set.status === "SCHEDULED" || set.status === "APPLIED" ? "The effect when it was agreed" : "What it would have done"}</h3><ImpactReport impact={set.impact} /></div> : null}
      {set.decisionNote ? <p><span className="font-medium">Note: </span>{set.decisionNote}</p> : null}
      {set.cancelReason ? <p><span className="font-medium">Cancelled: </span>{set.cancelReason}</p> : null}
      <WhoDidWhat steps={set.did} waiting={set.waiting} />
    </>
  );
}

function ChangeCard({ w, set, focused }: { w: Workspace; set: ChangeSetView; focused: boolean }) {
  const ref = useFocus(focused);
  const change = useChange();
  const [mode, setMode] = useState<"approve" | "decline" | "cancel" | null>(null);
  const [note, setNote] = useState("");
  const editing = set.status === "DRAFT" && set.mine;
  const canDecide = set.status === "SUBMITTED" && !set.cannotDecide;
  const send = () => change.run(() => (mode === "cancel" ? cancelChange({ id: set.id, reason: note }) : decideChange({ id: set.id, approve: mode === "approve", note, seen: set.seen })));
  return (
    <div ref={ref} className={focused ? "rounded-xl ring-2 ring-primary/40" : undefined} data-testid="change-set">
      <CalmCard title={set.title} meta={<><Badge variant={set.problem ? "destructive" : TONE[set.status]}>{set.statusText}</Badge><span className="text-sm text-muted-foreground">{formatDisplayDate(set.effectiveOn)}</span></>}>
        <div className="space-y-4 text-sm">
          {editing ? <DraftForm w={w} set={set} /> : (
            <>
              <Facts set={set} />
              {set.cannotDecide ? <p className="text-muted-foreground">{set.cannotDecide}</p> : null}
              {canDecide && set.alone ? <p className="text-muted-foreground">Nobody else can approve this, so you may. The record will say so.</p> : null}
              {canDecide && set.effectiveOn <= todayIsoDate() ? <p className="text-warning-ink">Its day has come, so approving it changes the reporting lines at once.</p> : null}
              {mode ? (
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
                  <label className="block space-y-1"><span className="block font-medium">{mode === "approve" ? "Note (if any)" : mode === "decline" ? "Why is it declined?" : "Why is it cancelled?"}</span><Input autoFocus name="note" maxLength={1000} required={mode !== "approve"} minLength={mode === "approve" ? undefined : 5} value={note} onChange={(e) => setNote(e.target.value)} /></label>
                  <div className="flex gap-2"><Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : mode === "approve" ? "Approve" : mode === "decline" ? "Decline" : "Cancel the change"}</Button><Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => { setMode(null); change.clear(); }}>Back</Button></div>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {canDecide ? <><Button type="button" size="sm" onClick={() => setMode("approve")}>Approve</Button><Button type="button" size="sm" variant="outline" onClick={() => setMode("decline")}>Decline</Button></> : null}
                  {set.status === "DRAFT" ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => copyChange(set.id))}>Copy into my own draft</Button> : <Button type="button" size="sm" variant={canDecide ? "ghost" : "outline"} onClick={() => setMode("cancel")}>Cancel the change</Button>}
                </div>
              )}
              {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            </>
          )}
        </div>
      </CalmCard>
    </div>
  );
}

function Closed({ set, focused }: { set: ChangeSetView; focused: boolean }) {
  const ref = useFocus(focused);
  const change = useChange();
  return (
    <div ref={ref} data-testid="change-set-closed">
      <details className="rounded-xl border border-border bg-card text-sm" open={focused}>
        <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3"><span className="font-medium">{set.title}</span><Badge variant={TONE[set.status]}>{set.statusText}</Badge><span className="text-muted-foreground">{formatDisplayDate(set.effectiveOn)}</span></summary>
        <div className="space-y-4 border-t border-border p-4">
          <Facts set={set} />
          {set.status !== "APPLIED" ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => copyChange(set.id))}>Copy into a new draft</Button> : null}
          {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
        </div>
      </details>
    </div>
  );
}

function DraftForm({ w, set, onSaved, onClose }: { w: Workspace; set: ChangeSetView | null; onSaved?: () => void; onClose?: () => void }) {
  const change = useChange();
  const today = todayIsoDate();
  const [title, setTitle] = useState(set?.title ?? "");
  const [reason, setReason] = useState(set?.reason ?? "");
  const [effectiveOn, setEffectiveOn] = useState(set?.effectiveOn ?? today);
  const [lines, setLines] = useState<Line[]>(() => set?.lines.map((l) => ({ positionId: l.positionId, reportsToPositionId: l.to })) ?? []);
  const [review, setReview] = useState<{ id: string; seen: string; lines: PlannedLine[] } | null>(null);
  const positions = w.positions.filter((p) => p.isActive);
  const label = (p: WorkspacePosition) => { const who = p.holderIds.map((id) => w.people.find((x) => x.id === id)?.name).filter(Boolean).join(", "); return `${seatName(p)}, ${who || "vacant"}`; };
  const free = positions.filter((p) => !p.isGovernance && !lines.some((l) => l.positionId === p.id));
  const save = () => saveChangeDraft({ id: review?.id ?? set?.id ?? null, seen: review?.seen ?? set?.seen ?? null, title, reason, effectiveOn, lines });
  const verb = w.approveReportingChanges ? "Send for approval" : effectiveOn > today ? "Schedule it" : "Change them now";
  return (
    <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); change.run(save, () => onSaved?.()); }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="block space-y-1"><span className="block font-medium">Name</span><Input name="title" required minLength={3} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="block space-y-1"><span className="block font-medium">First day</span><Input type="date" name="effectiveOn" required min={today} value={effectiveOn} onChange={(e) => setEffectiveOn(e.target.value)} /></label>
      </div>
      <label className="block space-y-1"><span className="block font-medium">Reason (if any)</span><Input name="reason" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">Positions that move</legend>
        {lines.map((l) => {
          const seat = w.positions.find((p) => p.id === l.positionId);
          const now = seat?.reportsToPositionId ? w.positions.find((p) => p.id === seat.reportsToPositionId) : null;
          return (
            <div key={l.positionId} className="grid items-center gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_1fr_auto]" data-testid="change-line">
              <div className="min-w-0"><p className="font-medium">{seat ? label(seat) : "A position that no longer exists"}</p><p className="text-xs text-muted-foreground">Now reports to {now ? seatName(now) : "nobody"}</p></div>
              <select aria-label={`${seat ? seatName(seat) : "Position"} will report to`} className="w-full min-w-0" value={l.reportsToPositionId ?? ""} onChange={(e) => setLines(lines.map((x) => (x === l ? { ...x, reportsToPositionId: e.target.value || null } : x)))}><option value="">Nobody (top of the line)</option>{positions.filter((p) => p.id !== l.positionId).map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Take ${seat ? seatName(seat) : "it"} out`} onClick={() => setLines(lines.filter((x) => x !== l))}><Trash2 /></Button>
            </div>
          );
        })}
        <select aria-label="Add a position" className="w-full" value="" onChange={(e) => { const seat = w.positions.find((p) => p.id === e.target.value); if (seat) setLines([...lines, { positionId: seat.id, reportsToPositionId: seat.reportsToPositionId }]); }}><option value="">Add a position…</option>{free.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select>
      </fieldset>
      {change.error && !review ? <p role="alert" className="text-destructive">{change.error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={change.pending || !lines.length || title.trim().length < 3} onClick={() => change.run(save, (r) => { if (r.ok) setReview({ id: r.id, seen: r.seen, lines: r.lines }); })}>See the effect</Button>
        <Button type="submit" variant="outline" disabled={change.pending}>Save draft</Button>
        {set ? <Button type="button" variant="ghost" disabled={change.pending} onClick={() => change.run(() => cancelChange({ id: set.id, reason: "" }))}>Discard</Button> : <Button type="button" variant="ghost" onClick={onClose}>Close</Button>}
      </div>
      {review ? (
        <ImpactDialog
          title={title}
          summary={`${lines.length} ${lines.length === 1 ? "position" : "positions"}, from ${formatDisplayDate(effectiveOn)}.`}
          change={{ kind: "LINES", lines: review.lines, on: effectiveOn, changeSetId: review.id }}
          pending={change.pending}
          error={change.error}
          confirmLabel={verb}
          onClose={() => { setReview(null); change.clear(); if (!set) onSaved?.(); }}
          onConfirm={() => change.run(() => submitChange({ id: review.id, seen: review.seen }), () => { setReview(null); onSaved?.(); })}
        />
      ) : null}
    </form>
  );
}
