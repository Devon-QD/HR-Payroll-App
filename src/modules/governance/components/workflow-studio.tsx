"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Check, Expand, FileText, GitFork, Lock, Maximize, Minus, PanelLeft, PenLine, Plus, Redo2, Undo2, UserCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Modal } from "@/src/components/app/overlays/modal";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useUnsavedChangesWarning } from "@/src/lib/use-unsaved-changes";
import { archiveWorkflow, assignWorkflow, checkWorkflow, discardWorkflowVersion, endWorkflowRule, previewRoute, publishWorkflow, reviewPublish, saveWorkflowDraft, submitWorkflow } from "@/src/modules/governance/actions/workspace";
import { RouteOutcome, RouteSteps } from "@/src/modules/governance/components/route-steps";
import { KindOptions } from "@/src/modules/governance/components/kind-options";
import { selectorText, StagePanel, type Mode } from "@/src/modules/governance/components/studio-stage-panel";
import { PublishEffect, ReviewPanel } from "@/src/modules/governance/components/workflow-review";
import { StepSequence } from "@/src/modules/governance/components/studio-steps";
import { LibraryPanel } from "@/src/modules/governance/components/workflow-library";
import { WorkflowMenu } from "@/src/modules/governance/components/workflow-menu";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { StudioData } from "@/src/modules/governance/data/studio";
import { factLabel, fieldsUsed } from "@/src/modules/governance/lib/explain";
import { validateGraph, type GraphIssue } from "@/src/modules/governance/lib/graph";
import { addBeside, arrange, insertOn, moveStage, newStage, removeStage, updateStage } from "@/src/modules/governance/lib/graph-edit";
import { waysBack } from "@/src/modules/governance/lib/library";
import { ACTION_LABEL, END, SCOPE_LABEL, START, type ScopeType, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import type { PublishImpact, RouteView } from "@/src/modules/governance/services/impact";

const CARD = { w: 264, h: 92, gapX: 56, gapY: 60, side: 228 };
const LEVEL_NOTE: Record<Mode, string> = {
  quick: "What each step is and who does it.",
  custom: "Also reminders, notes, documents and conditions.",
  advanced: "Everything, including cover and where each step goes next.",
};
const ANY_STAGE = "The employee can withdraw the request until it is decided. What an officer may do is listed with each stage.";
/** The side panels are as tall as the drawing and scroll on their own. */
const PANEL = "h-[calc(100dvh-24.5rem)] min-h-[30rem] self-start overflow-y-auto overscroll-contain rounded-xl border border-border bg-card";
type Tab = "designer" | "rules" | "coverage" | "simulation" | "history";
const TABS: [Tab, string][] = [["designer", "Designer"], ["rules", "Rules"], ["coverage", "Coverage"], ["simulation", "Simulation"], ["history", "History"]];

type Layout = "three" | "two" | "phone";
/** The room the Studio itself has, whatever menus are open beside it. Null until measured: CSS alone decides until then. */
function useLayout() {
  const root = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const watch = new ResizeObserver(([entry]) => { const width = entry!.contentRect.width / rem; setLayout(width >= 60 ? "three" : width >= 44 ? "two" : "phone"); });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [root, layout] as const;
}
/** Kept while moving between workflows. */
let libraryWasOpen = true;

export function WorkflowStudio({ data, canEdit: mayEdit, canPublish, request }: { data: StudioData; canEdit: boolean; canPublish: boolean; /** The kind of request to try first. */ request?: string }) {
  const archived = data.template.archived;
  // A version being checked stays as it was sent.
  const canEdit = mayEdit && !data.submitted && !archived;
  const canSend = !data.submitted && !archived && (data.needsReview ? mayEdit : canPublish);
  const router = useRouter();
  const change = useChange();
  const [root, layout] = useLayout();
  const [library, setLibrary] = useState(libraryWasOpen);
  const [browsing, setBrowsing] = useState(false);
  const [stepOpen, setStepOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("designer");
  const [mode, setMode] = useState<Mode>("quick");
  const [past, setPast] = useState<WorkflowGraph[]>([]);
  const [future, setFuture] = useState<WorkflowGraph[]>([]);
  const [graph, setGraph] = useState(data.graph);
  const [saved, setSaved] = useState({ text: JSON.stringify(data.graph), at: data.draftUpdatedAt });
  const [selected, setSelected] = useState<string | null>(data.graph.stages[0]?.key ?? null);
  const [employeeId, setEmployeeId] = useState(data.employees[0]?.id ?? "");
  const [requestType, setRequestType] = useState(request && data.options.contexts.some((c) => c.code === request) ? request : data.rules[0]?.contextCode.startsWith("leave.") ? data.rules[0].contextCode : "leave.vacation");
  const [live, setLive] = useState<{ key: string; route: RouteView } | null>(null);
  const [issues, setIssues] = useState<GraphIssue[] | null>(null);
  const [publishing, setPublishing] = useState<{ from: string; note: string } | null>(null);
  const [effect, setEffect] = useState<{ key: string; result: PublishImpact | { error: string } } | null>(null);
  const dirty = JSON.stringify(graph) !== saved.text;

  const edit = (next: WorkflowGraph) => { if (next === graph) return; setPast((p) => [...p.slice(-49), graph]); setFuture([]); setGraph(next); setIssues(null); };
  const undo = () => { const prev = past.at(-1); if (!prev) return; setFuture((f) => [graph, ...f]); setPast((p) => p.slice(0, -1)); setGraph(prev); };
  const redo = () => { const [next, ...rest] = future; if (!next) return; setPast((p) => [...p, graph]); setFuture(rest); setGraph(next); };

  // Names on the cards come from the live resolver for the chosen employee.
  const key = JSON.stringify([graph, employeeId, requestType]);
  useEffect(() => {
    if (!employeeId || validateGraph(graph).some((i) => i.level === "error")) return;
    let on = true;
    const timer = setTimeout(() => { previewRoute({ employeeId, requestType, graph }).then((route) => { if (on) setLive({ key, route }); }, () => undefined); }, 350);
    return () => { on = false; clearTimeout(timer); };
  }, [key, graph, employeeId, requestType]);
  // Closing the tab or following a link with an unsaved draft asks first.
  const unsavedDialog = useUnsavedChangesWarning(dirty);

  const quickIssues = useMemo(() => issues ?? validateGraph(graph), [issues, graph]);
  const broken = quickIssues.some((i) => i.level === "error");
  // Who it would change is shown before the button can be pressed.
  const effectKey = publishing ? JSON.stringify([graph, publishing.from]) : null;
  const loadEffect = useCallback((k: string, from: string) => reviewPublish({ templateId: data.template.id, graph, on: from || null }).then((result) => setEffect({ key: k, result }), () => setEffect({ key: k, result: { error: "What this changes could not be worked out." } })), [data.template.id, graph]);
  useEffect(() => { if (effectKey && effect?.key !== effectKey) void loadEffect(effectKey, publishing!.from); }, [effectKey, effect?.key, loadEffect, publishing]);
  const shownEffect = effect && effect.key === effectKey ? effect.result : null;
  const save = (then?: (at: string | null) => void) => change.run(() => saveWorkflowDraft({ templateId: data.template.id, graph, changeNote: publishing?.note ?? "", expectedUpdatedAt: saved.at }), (r) => { setSaved({ text: JSON.stringify(graph), at: r.ok ? (r.updatedAt ?? null) : saved.at }); then?.(r.ok ? (r.updatedAt ?? null) : null); });
  const publish = () => {
    if (!publishing) return;
    const go = (expectedUpdatedAt: string | null) => change.run(() => (data.needsReview ? submitWorkflow : publishWorkflow)({ templateId: data.template.id, from: publishing.from || null, expectedUpdatedAt }), () => { setPublishing(null); setSaved((s) => ({ ...s, at: null })); });
    if (dirty || !data.draftUpdatedAt || publishing.note.trim()) save(go); else go(saved.at);
  };
  const ordered = useMemo(() => { const { spots } = arrange(graph); return [...graph.stages].sort((a, b) => spots.get(a.key)!.row - spots.get(b.key)!.row || spots.get(a.key)!.column - spots.get(b.key)!.column); }, [graph]);
  const stage = graph.stages.find((s) => s.key === selected);
  const index = ordered.findIndex((s) => s.key === selected);
  const at = live?.route.stages.find((s) => s.key === selected);
  const cover = at?.officers.find((o) => o.capacity === "TEMPORARY");
  const coverRow = data.covers.find((c) => c.reference && c.reference === cover?.reference);
  const employee = data.employees.find((e) => e.id === employeeId);

  // One set of settings, drawn beside the route or inside the open step.
  const level = <div className="space-y-1.5"><div role="group" aria-label="Editing level" className="flex w-fit rounded-md border border-border bg-card p-0.5 text-sm">{(["quick", "custom", "advanced"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className="rounded-md px-3 py-1 capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring/40 aria-pressed:bg-tint aria-pressed:font-medium aria-pressed:text-primary">{m}</button>)}</div><p className="text-xs text-muted-foreground">{LEVEL_NOTE[mode]}</p></div>;
  const settings = stage ? (
      <StagePanel
        graph={graph} stage={stage} index={index} total={ordered.length} data={data} mode={mode} disabled={!canEdit}
        issues={quickIssues.filter((i) => i.level === "error" && i.stageKey === stage.key).map((i) => i.message)}
        onGraph={edit} onStage={(c) => edit(updateStage(graph, stage.key, c))} onStep={(by) => setSelected(ordered[index + by]?.key ?? null)}
        onRemove={() => { setSelected(ordered[index - 1]?.key ?? ordered[index + 1]?.key ?? null); edit(removeStage(graph, stage.key)); }}
      >
        {at?.officers.length ? <div className="space-y-1 border-t border-border pt-4"><h3 className="font-medium">For {employee?.name}</h3>{at.officers.map((o, i) => <p key={i}>{o.name}{o.positionTitle ? `, ${o.positionTitle}` : ""}<span className="block text-xs text-muted-foreground">{o.capacityLabel}</span></p>)}</div> : null}
        {cover ? (
          <div className="space-y-2 rounded-lg border border-dashed border-primary/50 bg-tint p-3">
            <div className="flex items-center justify-between gap-2"><h3 className="font-medium">Temporary signing authority</h3><Badge variant="success">Active</Badge></div>
            <p>{cover.name} signs for {cover.onBehalfOf}{coverRow ? `, ${formatDisplayDate(coverRow.from)}${coverRow.to ? ` to ${formatDisplayDate(coverRow.to)}` : ""}` : ""}. {cover.reference}</p>
            <p className="text-xs text-muted-foreground">Signing authority only. No change to position, duties or reporting relationships.</p>
            <Button nativeButton={false} size="sm" variant="outline" render={<Link href="/governance/authority" />}>View authority</Button>
          </div>
        ) : null}
      </StagePanel>
  ) : null;

  return (
    <div ref={root} className="@container space-y-4" data-testid="workflow-studio">
      <div role="tablist" aria-label="Workflow Studio" className="flex flex-wrap gap-1 border-b border-border">{TABS.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-selected:border-primary aria-selected:font-medium aria-selected:text-primary">{text}</button>)}</div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex min-w-0 basis-full items-center gap-2 @min-[44rem]:basis-auto @min-[44rem]:self-center">
          <Button type="button" size="icon-sm" variant="outline" aria-label="Workflow library" aria-expanded={layout === "three" ? library : browsing} onClick={() => { if (layout === "three") { libraryWasOpen = !library; setLibrary(!library); } else setBrowsing(true); }}><PanelLeft /></Button>
          <h2 className="min-w-0 truncate font-semibold text-heading">{data.template.name}</h2>
          <Badge variant={archived ? "secondary" : dirty || data.status === "Draft" ? "warning" : data.status === "Live" ? "success" : "info"}>{dirty ? "Not saved" : data.status}</Badge>
        </div>
        <div className="min-w-0 flex-1 basis-32 @min-[44rem]:max-w-56"><label htmlFor="studio-who" className="text-xs text-muted-foreground">Try it for</label><select id="studio-who" aria-label="Employee" className="mt-1 w-full" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>{data.employees.map((e) => <option key={e.id} value={e.id}>{[e.name, e.position].filter(Boolean).join(" · ")}</option>)}</select></div>
        <div className="min-w-0 flex-1 basis-32 @min-[44rem]:max-w-48"><label htmlFor="studio-type" className="text-xs text-muted-foreground">Request</label><select id="studio-type" className="mt-1 w-full" value={requestType} onChange={(e) => setRequestType(e.target.value)}>{data.options.contexts.filter((c) => c.code.includes(".") || ["overtime", "appraisal", "assets", "procurement", "finance"].includes(c.code)).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canEdit ? <><Button type="button" size="icon-sm" variant="ghost" aria-label="Undo" disabled={!past.length} onClick={undo}><Undo2 /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label="Redo" disabled={!future.length} onClick={redo}><Redo2 /></Button></> : null}
          <Button type="button" variant="outline" onClick={() => void checkWorkflow(graph).then(setIssues)}>Validate</Button>
          {canEdit ? <Button type="button" variant="outline" disabled={!dirty || change.pending} onClick={() => save()}>{change.pending ? "Saving…" : "Save draft"}</Button> : null}
          {canSend ? <Button type="button" disabled={broken || change.pending || (!dirty && !data.draftUpdatedAt)} onClick={() => { change.clear(); setPublishing({ from: "", note: "" }); }}>{data.needsReview ? "Send to be checked" : "Publish"}</Button> : null}
          {mayEdit ? <WorkflowMenu workflow={data.row} canPublish={canPublish} onDeleted={() => router.replace("/governance/studio")} /> : null}
        </div>
      </div>
      {archived ? <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted p-3 text-sm" data-testid="workflow-archived"><p className="flex-1">{archived}. Nobody uses it, and it cannot be changed.</p>{mayEdit ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => archiveWorkflow({ templateId: data.template.id, archive: false }))}>Bring back</Button> : null}</div> : null}
      <ReviewPanel data={data} canTakeBack={mayEdit} />
      {change.error && !publishing ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      {issues ? <div role="status" className={cn("rounded-xl border p-3 text-sm", issues.length ? "border-warning/40 bg-warning/10" : "border-success/40 bg-success-bg")}>{issues.length ? <ul className="space-y-1">{issues.map((i, n) => <li key={n}>{i.level === "error" ? "Fix: " : "Note: "}{i.message}</li>)}</ul> : "Ready to publish. Every stage has an officer and leads to the end."}</div> : null}

      <div className={cn("grid gap-4", library && "@min-[60rem]:grid-cols-[13rem_minmax(0,1fr)]")}>
      {library && (layout === null || layout === "three") ? <aside className={cn(PANEL, "hidden p-3 @min-[60rem]:block")}><LibraryPanel library={data.library} current={data.template.id} canEdit={mayEdit} inUse={data.liveName === "Live"} /></aside> : null}
      <div className="min-w-0">
      {tab === "designer" ? (
        <div className="grid gap-4 @min-[44rem]:grid-cols-[minmax(0,1fr)_19rem]">
          {layout === "phone" ? null : <div className="hidden min-w-0 space-y-2 @min-[44rem]:block"><Canvas graph={graph} data={data} route={live?.route ?? null} stale={live?.key !== key} selected={selected} disabled={!canEdit} advanced={mode === "advanced"} issues={quickIssues} onSelect={setSelected} onChange={edit} /><p className="text-xs text-muted-foreground">{ANY_STAGE}</p></div>}
          {layout === null || layout === "phone" ? <div className="space-y-3 @min-[44rem]:hidden">{level}<StepSequence graph={graph} data={data} route={live?.route ?? null} stale={live?.key !== key} open={stepOpen ? selected : null} disabled={!canEdit} issues={quickIssues} onOpen={(k) => { setStepOpen(k != null); if (k) setSelected(k); }} onChange={edit}>{layout === "phone" ? settings : null}</StepSequence><p className="text-xs text-muted-foreground">{ANY_STAGE}</p></div> : null}
          {layout === "phone" ? null : <aside className={cn(PANEL, "hidden space-y-4 p-4 @min-[44rem]:block")}>{level}{settings ?? <p className="text-sm text-muted-foreground">Choose a stage to edit it, or press + on an arrow to add one.</p>}</aside>}
        </div>
      ) : null}
      {tab === "rules" ? <Rules data={data} canPublish={canPublish && !archived} /> : null}
      {tab === "coverage" ? <CoverageTab data={data} route={live?.route ?? null} employee={employee?.name ?? ""} /> : null}
      {tab === "simulation" ? <Simulator data={data} graph={graph} employeeId={employeeId} requestType={requestType} broken={broken} /> : null}
      {tab === "history" ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
          {data.versions.map((v) => <li key={v.id} className="flex flex-wrap items-start gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 font-medium">Version {v.version}<Badge variant={v.status === "ACTIVE" ? (data.liveName === "Live" ? "success" : "info") : v.status === "DRAFT" ? "warning" : v.status === "SCHEDULED" ? "info" : "secondary"}>{({ ACTIVE: data.liveName, DRAFT: "Draft", SCHEDULED: "Scheduled", SUBMITTED: "Being checked", SUPERSEDED: "Replaced", DISCARDED: "Discarded" } as Record<string, string>)[v.status] ?? v.status}</Badge></p><p className="text-muted-foreground">{v.stages.join(" → ") || "No stages"}</p><p className="text-xs text-muted-foreground">Started by {v.by ?? "the system"}, {formatDisplayDateTime(v.at)}{v.sentAt ? ` · Sent to be checked by ${v.sentBy ?? "a former user"}, ${formatDisplayDateTime(v.sentAt)}` : ""}{v.reviewedAt ? ` · ${v.publishedAt || v.status === "SCHEDULED" ? "Approved" : "Declined"} by ${v.reviewedBy ?? "a former user"}, ${formatDisplayDateTime(v.reviewedAt)}` : ""}{v.publishedAt ? ` · Published by ${v.publishedBy ?? "the system"}, ${formatDisplayDateTime(v.publishedAt)}` : ""}{v.status === "SCHEDULED" && v.from ? ` · From ${formatDisplayDate(v.from)}` : ""}</p>{v.note ? <p>{v.note}</p> : null}{v.reviewNote ? <p>Note from the check: {v.reviewNote}</p> : null}{v.impact ? <details className="mt-1"><summary className="cursor-pointer rounded-sm text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40">What it changed for people</summary><div className="mt-2 space-y-2"><PublishEffect impact={v.impact} /></div></details> : null}</div>{canPublish && (v.status === "DRAFT" || v.status === "SCHEDULED") ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => discardWorkflowVersion(v.id), () => { window.location.reload(); })}>{v.status === "SCHEDULED" ? "Cancel" : "Discard"}</Button> : null}</li>)}
        </ul>
      ) : null}
      </div>
      </div>

      {unsavedDialog}
      <Drawer open={browsing} onOpenChange={setBrowsing} title="Workflows"><LibraryPanel library={data.library} current={data.template.id} canEdit={mayEdit} inUse={data.liveName === "Live"} /></Drawer>
      <Modal open={publishing != null} onOpenChange={(o) => { if (!o) setPublishing(null); }} title={data.needsReview ? "Send this workflow to be checked" : "Publish this workflow"} description={data.needsReview ? "Someone else checks it before it is published. Nothing changes until then." : "New requests use it. Requests already open keep the version they started with."} footer={<><Button type="button" variant="outline" onClick={() => setPublishing(null)}>Cancel</Button><Button type="button" disabled={change.pending || !shownEffect || "error" in shownEffect || Boolean(shownEffect.refusal)} onClick={publish}>{change.pending ? (data.needsReview ? "Sending…" : "Publishing…") : data.needsReview ? "Send" : publishing?.from ? "Schedule" : "Publish now"}</Button></>}>
        {publishing ? <div className="space-y-4 text-sm">{change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}{quickIssues.map((i, n) => <p key={n} className="text-warning-ink">{i.message}</p>)}<div><label htmlFor="pub-note" className="block font-medium">What changed</label><Input id="pub-note" className="mt-1.5" value={publishing.note} onChange={(e) => setPublishing({ ...publishing, note: e.target.value })} /></div><div><label htmlFor="pub-from" className="block font-medium">Start on (leave blank for now)</label><Input id="pub-from" type="date" className="mt-1.5" min={todayIsoDate()} value={publishing.from} onChange={(e) => setPublishing({ ...publishing, from: e.target.value })} /></div><section aria-label="What it changes" aria-live="polite" className="space-y-2 border-t border-border pt-4"><h3 className="font-semibold text-heading">What it changes</h3>{!shownEffect ? <p className="text-muted-foreground">Working out who it changes…</p> : "error" in shownEffect ? <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">{shownEffect.error}<Button type="button" size="sm" variant="outline" onClick={() => setEffect(null)}>Try again</Button></p> : <PublishEffect impact={shownEffect} />}</section></div> : null}
      </Modal>
    </div>
  );
}

function Canvas({ graph, data, route, stale, selected, disabled, advanced, issues, onSelect, onChange }: { graph: WorkflowGraph; data: StudioData; route: RouteView | null; stale: boolean; selected: string | null; disabled: boolean; advanced: boolean; issues: GraphIssue[]; onSelect: (k: string) => void; onChange: (g: WorkflowGraph) => void }) {
  const [zoom, setZoom] = useState(1);
  const frame = useRef<HTMLDivElement>(null);
  const { spots, rows } = useMemo(() => arrange(graph), [graph]);
  const columns = Math.max(1, ...[...spots.values()].map((s) => s.columns));
  const back = waysBack(graph);
  const covered = route?.stages.some((s) => s.officers[0]?.onBehalfOf) ?? false;
  const width = columns * CARD.w + (columns - 1) * CARD.gapX + (covered ? CARD.side * 2 + 80 : 2 * (64 + back.length * 14));
  const height = rows * CARD.h + (rows - 1) * CARD.gapY + 48;
  const place = (key: string) => { const s = spots.get(key)!; const rowWidth = s.columns * CARD.w + (s.columns - 1) * CARD.gapX; return { x: (width - rowWidth) / 2 + s.column * (CARD.w + CARD.gapX), y: 24 + s.row * (CARD.h + CARD.gapY) }; };
  const linear = columns === 1;
  const fit = () => { const el = frame.current; if (el) setZoom(Math.min(1.2, Math.max(0.35, Math.min((el.clientWidth - 16) / width, (el.clientHeight - 60) / height)))); };
  // The middle stays in view when the drawing gets wider or narrower.
  useEffect(() => { const el = frame.current; if (el && el.clientWidth < width) el.scrollLeft = (width - el.clientWidth) / 2; }, [width]);
  const humans = graph.stages.filter((s) => s.action !== "NOTIFY").length;
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card">
      <div ref={frame} className="h-[calc(100dvh-24.5rem)] min-h-[30rem] overflow-auto" style={{ backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)", backgroundSize: "20px 20px" }}>
        <div style={{ width: width * zoom, height: (height + 56) * zoom }} className="mx-auto">
          <div style={{ width, height, transform: `scale(${zoom})`, transformOrigin: "0 0" }} className="relative">
            <svg width={width} height={height} className="pointer-events-none absolute inset-0" aria-hidden>
              <defs><marker id="gov-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" className="fill-border-strong" /></marker><marker id="gov-back" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" className="fill-warning" /></marker></defs>
              {graph.transitions.map((t) => { const a = place(t.from), b = place(t.to); const x1 = a.x + CARD.w / 2, y1 = a.y + CARD.h, x2 = b.x + CARD.w / 2, y2 = b.y; const skip = (spots.get(t.to)!.row - spots.get(t.from)!.row) > 1; const side = skip ? CARD.w / 2 + 34 : 0; return <path key={`${t.from}>${t.to}`} d={skip ? `M${x1},${y1} C${x1 + side},${y1 + 26} ${x1 + side},${y1 + 26} ${x1 + side},${y1 + 60} L${x1 + side},${y2 - 60} C${x1 + side},${y2 - 26} ${x2},${y2 - 34} ${x2},${y2 - 3}` : `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2 - 3}`} className="fill-none stroke-border-strong" strokeWidth={1.75} strokeDasharray={t.condition || t.otherwise ? "5 4" : undefined} markerEnd="url(#gov-arrow)" />; })}
              {back.map((w, i) => { const a = place(w.from), b = place(w.to), x = Math.min(a.x, b.x) - 24 - i * 14, y1 = a.y + CARD.h / 2 - 8, y2 = b.y + CARD.h / 2 + 8; return <path key={`${w.from}<${w.to}`} d={`M${a.x},${y1} C${x},${y1} ${x},${y1} ${x},${y1 - 24} L${x},${y2 + 24} C${x},${y2} ${x},${y2} ${b.x - 3},${y2}`} className="fill-none stroke-warning" strokeWidth={1.75} strokeDasharray="2 4" markerEnd="url(#gov-back)" />; })}
              {graph.stages.map((s) => { const r = route?.stages.find((x) => x.key === s.key); if (!r?.officers.some((o) => o.onBehalfOf)) return null; const p = place(s.key); return <path key={s.key} d={`M${p.x + CARD.w},${p.y + CARD.h / 2} h28`} className="fill-none stroke-primary" strokeWidth={1.75} strokeDasharray="5 4" />; })}
            </svg>
            {disabled ? null : graph.transitions.map((t) => { const a = place(t.from), b = place(t.to); const skip = (spots.get(t.to)!.row - spots.get(t.from)!.row) > 1; const x = skip ? a.x + CARD.w + 34 : (a.x + b.x) / 2 + CARD.w / 2; return <button key={`${t.from}+${t.to}`} type="button" aria-label="Add a stage here" onClick={() => { const s = newStage(graph); onChange(insertOn(graph, t, s)); onSelect(s.key); }} style={{ left: x - 13, top: (a.y + CARD.h + b.y) / 2 - 13 }} className="absolute z-10 grid size-[26px] place-items-center rounded-full border border-border-strong bg-card text-primary outline-none hover:border-primary hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring/40"><Plus className="size-3.5" /></button>; })}
            {graph.transitions.filter((t) => t.condition || t.otherwise).map((t) => { const a = place(t.from), b = place(t.to); return <span key={`${t.from}?${t.to}`} style={{ left: (a.x + b.x) / 2 + CARD.w / 2 + 18, top: (a.y + CARD.h + b.y) / 2 - 10 }} className="absolute z-10 rounded-full border border-border bg-card px-2 py-0.5 text-[0.6875rem] text-muted-foreground">{t.otherwise ? "Otherwise" : "If"}</span>; })}
            <SystemCard at={place(START)} icon={<FileText className="size-4" aria-hidden />} title="Employee submission" text="Sent in by the employee" />
            {graph.stages.map((s, n) => {
              const p = place(s.key);
              const r = route?.stages.find((x) => x.key === s.key);
              const first = r?.officers[0];
              const absent = first?.onBehalfOf;
              const error = issues.some((i) => i.level === "error" && i.stageKey === s.key);
              const number = graph.stages.length > 1 ? [...graph.stages].sort((x, y) => spots.get(x.key)!.row - spots.get(y.key)!.row).findIndex((x) => x.key === s.key) + 1 : n + 1;
              return (
                <div key={s.key}>
                  <div style={{ left: p.x, top: p.y, width: CARD.w, height: CARD.h }} className={cn("absolute rounded-xl border bg-card transition-[border-color,background-color] duration-hover", selected === s.key ? "border-primary bg-tint" : "border-border-strong", error && "border-destructive", r?.result === "NOT_NEEDED" && "opacity-60")}>
                    <button type="button" onClick={() => onSelect(s.key)} aria-pressed={selected === s.key} className="flex size-full items-start gap-3 rounded-xl p-3 pr-10 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-tint text-primary">{s.action === "NOTIFY" ? <Bell className="size-4" aria-hidden /> : s.action === "APPROVE" ? <UserCheck className="size-4" aria-hidden /> : <PenLine className="size-4" aria-hidden />}</span>
                      <span className={cn("min-w-0 flex-1 text-sm", stale && "opacity-70")}>
                        <span className="block truncate font-semibold">{absent ?? (r && r.officers.length > 1 ? `${r.officers.length} officers` : first?.name) ?? (s.action === "NOTIFY" ? "The employee is told" : selectorText(s.selector, data.options))}</span>
                        <span className="block truncate text-xs text-muted-foreground">{ACTION_LABEL[s.action]} · {s.name}</span>
                        <span className="mt-1 flex gap-1 overflow-hidden whitespace-nowrap"><Badge variant="secondary">Stage {number}</Badge>{absent ? <Badge variant="warning">Cannot sign now</Badge> : null}{r?.result === "HOLD" ? <Badge variant="warning">On hold</Badge> : null}{r?.result === "NOT_NEEDED" ? <Badge variant="outline">Not needed</Badge> : null}{s.condition ? <Badge variant="outline">If</Badge> : null}{!s.mandatory ? <Badge variant="outline">Optional</Badge> : null}{s.escalateAfterHours ? <Badge variant="outline">Moves on, {s.escalateAfterHours} h</Badge> : null}</span>
                      </span>
                    </button>
                    {disabled ? null : <div className="absolute right-1 top-1"><OverflowMenu label={`Actions for ${s.name}`} items={[...(linear ? [{ key: "up", label: "Move up", disabled: number === 1, onSelect: () => onChange(moveStage(graph, s.key, -1)) }, { key: "down", label: "Move down", disabled: number === graph.stages.length, onSelect: () => onChange(moveStage(graph, s.key, 1)) }] : []), ...(advanced || linear ? [{ key: "beside", label: "Add a stage beside it", onSelect: () => { const x = newStage(graph); onChange(addBeside(graph, s.key, x)); onSelect(x.key); } }] : []), { key: "remove", label: "Remove", destructive: true, separatorBefore: true, onSelect: () => onChange(removeStage(graph, s.key)) }]} /></div>}
                  </div>
                  {absent && first ? <div style={{ left: p.x + CARD.w + 28, top: p.y + 6, width: CARD.side - 20 }} className="absolute rounded-xl border border-dashed border-primary/60 bg-card p-2.5 text-xs"><p className="font-semibold">{first.name}</p><p className="text-muted-foreground">{first.capacityLabel}{first.reference ? ` · ${first.reference}` : ""}</p>{first.capacity === "TEMPORARY" ? <p className="mt-0.5 text-muted-foreground">No change to job duties</p> : null}</div> : null}
                </div>
              );
            })}
            <SystemCard at={place(END)} final icon={<Bell className="size-4" aria-hidden />} title="Employee notification" text="Sent automatically after the last stage" />
          </div>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-2 border-t border-border bg-card px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><Check className="size-3.5 text-success" aria-hidden />{humans} human {humans === 1 ? "stage" : "stages"}</span>
        {back.length ? <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dotted border-warning" aria-hidden />Sent back</span> : null}
        {columns > 1 ? <span className="flex items-center gap-1"><GitFork className="size-3.5" aria-hidden />Side by side</span> : null}
        <span className="ml-auto flex items-center gap-1"><Button type="button" size="sm" variant="ghost" onClick={fit}><Maximize />Fit</Button><Button type="button" size="icon-sm" variant="ghost" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.35, z - 0.1))}><Minus /></Button><span className="w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span><Button type="button" size="icon-sm" variant="ghost" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.8, z + 0.1))}><Plus /></Button><Button type="button" size="icon-sm" variant="ghost" aria-label="Full screen" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.parentElement?.requestFullscreen())}><Expand /></Button></span>
      </div>
    </div>
  );
}

function SystemCard({ at, icon, title, text, final = false }: { at: { x: number; y: number }; icon: React.ReactNode; title: string; text: string; final?: boolean }) {
  return (
    <div style={{ left: at.x, top: at.y, width: CARD.w, height: CARD.h }} className={cn("absolute flex items-center gap-3 rounded-xl border p-3 text-sm", final ? "border-success/50 bg-success-bg" : "border-border-strong bg-muted")}>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-card", final && "text-success")}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-xs text-muted-foreground">{text}</span></span>
      {final ? <Lock className="size-4 text-success" aria-label="Cannot be changed" /> : null}
    </div>
  );
}

function Rules({ data, canPublish }: { data: StudioData; canPublish: boolean }) {
  const change = useChange();
  const [r, set] = useState({ contextCode: "leave.vacation", scopeType: "ORGANIZATION" as ScopeType, scopeId: "", mandatory: false, from: todayIsoDate(), to: "", reason: "" });
  const list = r.scopeType === "DEPARTMENT" ? data.options.departments : r.scopeType === "PROFILE" ? data.options.profiles : r.scopeType === "LOCATION" ? data.options.locations : r.scopeType === "POSITION" ? data.options.positions : data.employees;
  return (
    <div className="grid gap-5 text-sm lg:grid-cols-2">
      <section className="space-y-2"><h2 className="font-semibold text-heading">Used for</h2>{data.rules.length ? <ul className="divide-y divide-border rounded-xl border border-border bg-card">{data.rules.map((x) => <li key={x.id} className="flex items-center gap-3 px-3 py-2"><span className="flex-1"><span className="font-medium">{x.context}</span> for {x.scope}<span className="block text-xs text-muted-foreground">From {x.from}{x.to ? ` to ${x.to}` : ""}{x.mandatory ? " · mandatory" : ""}</span></span>{canPublish ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => endWorkflowRule(x.id))}>End</Button> : null}</li>)}</ul> : <p className="rounded-xl border border-border bg-card p-4 text-muted-foreground">No request uses this workflow yet.</p>}<p className="text-xs text-muted-foreground">A rule for one leave type comes before its category, and a category before all leave. Then the closest rule wins: one person, then position, employment profile, classification, department, location, whole organisation. Mandatory rules come first.</p></section>
      {canPublish ? (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4"><h2 className="font-semibold text-heading">Use this workflow for</h2>
          {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
          <div><label htmlFor="r-type" className="block font-medium">Kind of request</label><select id="r-type" className="mt-1.5 w-full" value={r.contextCode} onChange={(e) => set({ ...r, contextCode: e.target.value })}><KindOptions kinds={data.options.contexts.filter((c) => !["administrative", "secondary", "technical", "functional", "project"].includes(c.code))} /></select></div>
          <div className="grid grid-cols-2 gap-3"><div><label htmlFor="r-scope" className="block font-medium">For</label><select id="r-scope" className="mt-1.5 w-full" value={r.scopeType} onChange={(e) => set({ ...r, scopeType: e.target.value as ScopeType, scopeId: "" })}>{(["ORGANIZATION", "LOCATION", "DEPARTMENT", "PROFILE", "POSITION", "EMPLOYEE"] as const).filter((s) => s !== "PROFILE" || data.options.profiles.length > 0).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}</select></div>{r.scopeType !== "ORGANIZATION" ? <div><label htmlFor="r-id" className="block font-medium">Which one</label><select id="r-id" className="mt-1.5 w-full" value={r.scopeId} onChange={(e) => set({ ...r, scopeId: e.target.value })}><option value="">Choose</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div> : null}</div>
          <div className="grid grid-cols-2 gap-3"><div><label htmlFor="r-from" className="block font-medium">First day</label><Input id="r-from" type="date" className="mt-1.5" value={r.from} onChange={(e) => set({ ...r, from: e.target.value })} /></div><div><label htmlFor="r-to" className="block font-medium">Last day (optional)</label><Input id="r-to" type="date" className="mt-1.5" value={r.to} onChange={(e) => set({ ...r, to: e.target.value })} /></div></div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={r.mandatory} onChange={(e) => set({ ...r, mandatory: e.target.checked })} />Mandatory: closer rules cannot replace it</label>
          <Button type="button" disabled={change.pending || (r.scopeType !== "ORGANIZATION" && !r.scopeId)} onClick={() => change.run(() => assignWorkflow({ ...r, templateId: data.template.id, scopeId: r.scopeId || null, to: r.to || null }))}>Save rule</Button>
        </section>
      ) : null}
    </div>
  );
}

function CoverageTab({ data, route, employee }: { data: StudioData; route: RouteView | null; employee: string }) {
  const onRoute = new Set(route?.stages.flatMap((s) => s.officers.flatMap((o) => [o.name, o.onBehalfOf]).filter(Boolean)) ?? []);
  const rows = data.covers.filter((c) => onRoute.has(c.officer) || onRoute.has(c.substitute));
  return (
    <section className="space-y-3 text-sm"><p className="text-muted-foreground">Signing cover for the officers on {employee}&apos;s route.</p>
      {route?.stages.filter((s) => s.result === "ASSIGN" || s.result === "HOLD").map((s) => <div key={s.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3"><span className="font-medium">{s.name}</span><span>{s.officers.map((o) => o.onBehalfOf ? `${o.name} for ${o.onBehalfOf}` : o.name).join(", ") || "Nobody can sign"}</span>{s.officers.some((o) => o.onBehalfOf) ? <Badge variant="info">Covered</Badge> : s.result === "HOLD" ? <Badge variant="warning">On hold</Badge> : <Badge variant="success">Officer at work</Badge>}</div>)}
      {rows.length ? <ul className="divide-y divide-border rounded-xl border border-border bg-card">{rows.map((c) => <li key={c.id} className="px-3 py-2">{c.reference}: {c.substitute} for {c.officer}, {formatDisplayDate(c.from)}{c.to ? ` to ${formatDisplayDate(c.to)}` : ""}</li>)}</ul> : null}
      <Button nativeButton={false} variant="outline" render={<Link href="/governance/authority" />}>Manage signing cover</Button>
    </section>
  );
}

function Simulator({ data, graph, employeeId, requestType, broken }: { data: StudioData; graph: WorkflowGraph; employeeId: string; requestType: string; broken: boolean }) {
  const [f, set] = useState({ days: "5", amount: "", asOf: todayIsoDate(), which: "shown" as "shown" | "live" });
  const [facts, setFacts] = useState<Record<string, boolean | number>>({});
  // Yes or no facts are always offered. Figures only where the workflow asks for them.
  const known = ["days", "amount", "subjectIsOfficer", "officerAvailable", "managementLevel"];
  const asks = [...new Set([...fieldsUsed([graph]), ...data.options.fields.filter((x) => x.type === "yesno").map((x) => x.field)])].flatMap((k) => { const field = data.options.fields.find((x) => x.field === k.split(":")[0]); return field && field.type !== "text" && !known.includes(field.field) ? [{ key: k, type: field.type }] : []; });
  const [route, setRoute] = useState<RouteView | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => { setBusy(true); previewRoute({ employeeId, requestType, days: f.days ? Number(f.days) : null, amount: f.amount ? Number(f.amount) : null, asOf: f.asOf, facts, graph: f.which === "shown" ? graph : null }).then(setRoute, () => setRoute(null)).finally(() => setBusy(false)); };
  return (
    <div className="grid gap-5 text-sm lg:grid-cols-[22rem_minmax(0,1fr)]">
      <section className="space-y-3 self-start rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold text-heading">Try a request</h2>
        <p className="text-muted-foreground">{data.employees.find((e) => e.id === employeeId)?.name}, {data.options.contexts.find((c) => c.code === requestType)?.name}. Nothing is created or sent.</p>
        <div><label htmlFor="sim-which" className="block font-medium">Workflow</label><select id="sim-which" className="mt-1.5 w-full" value={f.which} onChange={(e) => set({ ...f, which: e.target.value as typeof f.which })}><option value="shown">The one shown here</option><option value="live">The one this person would get today</option></select></div>
        <div className="grid grid-cols-2 gap-3"><div><label htmlFor="sim-days" className="block font-medium">Working days</label><Input id="sim-days" type="number" min={0.5} step={0.5} className="mt-1.5" value={f.days} onChange={(e) => set({ ...f, days: e.target.value })} /></div><div><label htmlFor="sim-amount" className="block font-medium">Amount</label><Input id="sim-amount" type="number" className="mt-1.5" value={f.amount} onChange={(e) => set({ ...f, amount: e.target.value })} /></div></div>
        <div><label htmlFor="sim-day" className="block font-medium">Sent in on</label><Input id="sim-day" type="date" className="mt-1.5" value={f.asOf} onChange={(e) => set({ ...f, asOf: e.target.value })} /><p className="mt-1 text-xs text-muted-foreground">Absences and cover are judged on this day.</p></div>
        {asks.map((x) => x.type === "number"
          ? <div key={x.key}><label htmlFor={`sim-${x.key}`} className="block font-medium">{factLabel(x.key)}</label><Input id={`sim-${x.key}`} type="number" step="any" className="mt-1.5" value={String(facts[x.key] ?? "")} onChange={(e) => { const next = { ...facts }; if (e.target.value === "") delete next[x.key]; else next[x.key] = Number(e.target.value); setFacts(next); }} /></div>
          : <label key={x.key} className="flex items-center gap-2"><input type="checkbox" checked={Boolean(facts[x.key] ?? x.key === "isPaid")} onChange={(e) => setFacts({ ...facts, [x.key]: e.target.checked })} />{factLabel(x.key)}</label>)}
        <Button type="button" disabled={busy || (broken && f.which === "shown")} onClick={run}>{busy ? "Working out…" : "Run"}</Button>
      </section>
      <section aria-live="polite">{route ? <div className="space-y-3"><RouteOutcome route={route} /><RouteSteps route={route} /></div> : <p className="text-muted-foreground">Choose the details and run it to see who signs, and why.</p>}</section>
    </div>
  );
}
