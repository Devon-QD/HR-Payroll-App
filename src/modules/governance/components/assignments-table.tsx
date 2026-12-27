"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRightLeft, Route } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { addLinesToDraft } from "@/src/modules/governance/actions/change-sets";
import { ImpactDialog } from "@/src/modules/governance/components/impact-dialog";
import { newDraftTitle } from "@/src/modules/governance/components/line-change-dialog";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { ChangeSetView } from "@/src/modules/governance/data/change-sets";
import type { Workspace } from "@/src/modules/governance/data/workspace";
import { ASSIGNMENT_FILTERS, assignmentRows, bulkLines, filterAssignments, withBranch, type AssignmentFilter, type AssignmentRow, type LineDates, type LineGaps } from "@/src/modules/governance/lib/assignments";
import { seatName } from "@/src/modules/governance/lib/change-set";

const NOBODY = "nobody";
const PROBLEM = { NONE: "No manager set", CONFLICT: "Two rules clash", EMPTY: "Manager's position is empty", NO_POSITION: "Not in a position" } as const;

/** Every position, who holds it and who they answer to. Several can be moved together, always through a draft. */
export function AssignmentsTable({ workspace: w, dates, gaps, drafts, canEdit, seesGovernance, openPosition, openChange, checkRoute }: { workspace: Workspace; /** Null: still loading, or not for this viewer. */ dates: LineDates | null; gaps: LineGaps; drafts: ChangeSetView[]; canEdit: boolean; seesGovernance: boolean; openPosition: (id: string) => void; openChange: (id: string) => void; checkRoute: (employeeId: string) => void }) {
  const rows = useMemo(() => assignmentRows(w, dates ?? { positions: {}, people: {}, recordedFrom: null }, gaps), [w, dates, gaps]);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [bossPositionId, setBoss] = useState("");
  const [show, setShow] = useState<AssignmentFilter>("all");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [target, setTarget] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const branch = useMemo(() => (department ? withBranch(w.departments, department) : null), [w.departments, department]);
  const shown = useMemo(() => filterAssignments(rows, { query, departments: branch, bossPositionId, show }), [rows, query, branch, bossPositionId, show]);
  const shownIds = useMemo(() => new Set(shown.flatMap((r) => r.positionId ?? [])), [shown]);
  const bosses = useMemo(() => new Set(rows.map((r) => r.bossPositionId)), [rows]);
  const seats = useMemo(() => w.positions.filter((p) => p.isActive).sort((a, b) => a.title.localeCompare(b.title)), [w.positions]);
  // A position that has gone since it was ticked is no longer chosen.
  const chosen = useMemo(() => { const known = new Set(rows.flatMap((r) => r.positionId ?? [])); return [...picked].filter((id) => known.has(id)); }, [picked, rows]);
  const hidden = chosen.filter((id) => !shownIds.has(id)).length;
  const label = (id: string) => { const p = w.positions.find((x) => x.id === id)!; const who = p.holderIds.map((h) => w.people.find((x) => x.id === h)?.name).filter(Boolean).join(", "); return `${seatName(p)}, ${who || "vacant"}`; };
  const toggle = (id: string) => setPicked((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const toggleShown = (on: boolean) => setPicked((s) => { const next = new Set(s); for (const id of shownIds) if (on) next.add(id); else next.delete(id); return next; });
  const allShown = shownIds.size > 0 && [...shownIds].every((id) => picked.has(id));
  const clearFilters = () => { setQuery(""); setDepartment(""); setBoss(""); setShow("all"); };

  const tick = (r: AssignmentRow, className = "") => canEdit && r.positionId ? <input type="checkbox" className={className} aria-label={`Choose ${r.title}${r.name ? `, ${r.name}` : ""}`} checked={picked.has(r.positionId)} onChange={() => toggle(r.positionId!)} /> : null;
  const heading = (r: AssignmentRow) => r.positionId
    ? <button type="button" onClick={() => openPosition(r.positionId!)} className="text-left font-medium outline-none hover:underline focus-visible:underline">{r.title}</button>
    : canEdit ? <Link href={`/people/employees/${r.employeeId}`} className="font-medium text-primary hover:underline">No position</Link> : <span className="text-muted-foreground">No position</span>;
  const badges = (r: AssignmentRow) => <>
    {r.seat === "ACTING" ? <Badge variant="info">Acting{r.actingUntil ? ` until ${formatDisplayDate(r.actingUntil)}` : ""}</Badge> : r.seat === "EXTRA" ? <Badge variant="secondary">Extra position</Badge> : r.seat === "VACANT" ? <Badge variant="warning">Vacant</Badge> : null}
  </>;
  const reports = (r: AssignmentRow) => <>
    {r.boss ? <span className="block">{r.boss}</span> : null}
    {r.problem ? <Badge variant="warning">{PROBLEM[r.problem]}</Badge> : !r.boss ? <span className="text-muted-foreground">Nobody (top of the line)</span> : null}
    {r.source !== "POSITION" ? <span className="block text-xs text-muted-foreground">{r.source === "PERSON" ? "Their own reporting line" : "Set by a relationship rule"}</span> : null}
  </>;
  const since = (r: AssignmentRow) => r.since ? formatDisplayDate(r.since) : dates?.recordedFrom && (r.boss || r.problem === "NONE") ? <span className="text-muted-foreground">Before {formatDisplayDate(dates.recordedFrom)}</span> : null;
  const planned = (r: AssignmentRow) => r.planned.map((p) => canEdit
    ? <button key={p.id} type="button" onClick={() => openChange(p.id)} className="block text-left text-primary underline-offset-2 hover:underline focus-visible:underline">Changes on {formatDisplayDate(p.on)}</button>
    : <span key={p.id} className="block">Changes on {formatDisplayDate(p.on)}</span>);
  const route = (r: AssignmentRow) => seesGovernance && r.employeeId && r.seat !== "EXTRA" ? <Button type="button" size="icon-sm" variant="ghost" title="Check their approval route" aria-label={`Check the approval route for ${r.name}`} onClick={() => checkRoute(r.employeeId!)}><Route /></Button> : null;

  return (
    <div className="space-y-3" data-testid="assignments">
      <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
        <Input type="search" aria-label="Find a person or position" placeholder="Find a person or position" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full sm:w-64" />
        <select aria-label="Department" className="w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-56" value={department} onChange={(e) => setDepartment(e.target.value)}><option value="">All departments</option>{w.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select aria-label="Reports to" className="w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-64" value={bossPositionId} onChange={(e) => setBoss(e.target.value)}><option value="">Any manager</option>{seats.filter((p) => bosses.has(p.id)).map((p) => <option key={p.id} value={p.id}>{label(p.id)}</option>)}</select>
        <select aria-label="Show" className="w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-60" value={show} onChange={(e) => setShow(e.target.value as AssignmentFilter)}>{Object.entries(ASSIGNMENT_FILTERS).filter(([k]) => k !== "planned" || canEdit || seesGovernance).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">{shownIds.size} of {new Set(rows.flatMap((r) => r.positionId ?? [])).size} positions</span>
      </div>

      {canEdit && chosen.length ? (
        <div role="region" aria-label="Chosen positions" className="sticky top-2 z-30 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-card p-3 text-sm shadow-overlay">
          <span className="font-medium">{chosen.length} {chosen.length === 1 ? "position" : "positions"} chosen{hidden ? <span className="font-normal text-muted-foreground"> ({hidden} not shown)</span> : null}</span>
          <select aria-label="New manager" className="min-w-0 max-w-full flex-1 basis-56" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Will report to…</option>{seats.map((p) => <option key={p.id} value={p.id}>{label(p.id)}</option>)}<option value={NOBODY}>Nobody (top of the line)</option></select>
          <Button type="button" size="sm" disabled={!target} onClick={() => setReviewing(true)}><ArrowRightLeft />See the effect</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
        </div>
      ) : null}

      {shown.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">{rows.length ? <>Nothing matches. <Button type="button" size="sm" variant="outline" className="ml-2" onClick={clearFilters}>Show everyone</Button></> : "There are no positions yet."}</div>
      ) : (
        <>
          <div className="hidden max-h-[68dvh] overflow-auto rounded-xl border border-border bg-card md:block">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-left [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:border-border [&>th]:bg-muted [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium">
                  {canEdit ? <th scope="col" className="w-8"><input type="checkbox" aria-label="Choose every position shown" checked={allShown} onChange={(e) => toggleShown(e.target.checked)} /></th> : null}
                  <th scope="col">Position</th><th scope="col">Held by</th><th scope="col">Department</th><th scope="col">Reports to</th>
                  {dates ? <th scope="col">Since</th> : null}
                  {canEdit || seesGovernance ? <th scope="col">Planned</th> : null}
                  {seesGovernance ? <th scope="col"><span className="sr-only">Approval route</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key} data-testid="assignment-row" className="hover:bg-muted/50 [&>*]:border-b [&>*]:border-border [&>*]:px-3 [&>*]:py-2 [&>*]:align-top">
                    {canEdit ? <td>{tick(r, "mt-0.5")}</td> : null}
                    <th scope="row" className="text-left font-normal">{heading(r)}{r.code ? <span className="block font-mono text-xs text-muted-foreground">{r.code}</span> : null}</th>
                    <td><span className="flex flex-wrap items-center gap-1.5">{r.name}{badges(r)}</span></td>
                    <td className="text-muted-foreground">{r.department}</td>
                    <td>{reports(r)}</td>
                    {dates ? <td className="whitespace-nowrap tabular-nums">{since(r)}</td> : null}
                    {canEdit || seesGovernance ? <td className="whitespace-nowrap">{planned(r)}</td> : null}
                    {seesGovernance ? <td>{route(r)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2 md:hidden">
            {canEdit ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allShown} onChange={(e) => toggleShown(e.target.checked)} />Choose every position shown</label> : null}
            <ul className="space-y-2">
              {shown.map((r) => (
                <li key={r.key} className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm">
                  {tick(r, "mt-1")}
                  <div className="min-w-0 flex-1 space-y-1">
                    {heading(r)}{r.code ? <span className="ml-2 font-mono text-xs text-muted-foreground">{r.code}</span> : null}
                    <p className="flex flex-wrap items-center gap-1.5">{r.name}{badges(r)}</p>
                    <p className="text-xs text-muted-foreground">{r.department}</p>
                    <div><span className="text-xs text-muted-foreground">Reports to</span> {reports(r)}</div>
                    {dates && since(r) ? <p className="text-xs text-muted-foreground">Since: {since(r)}</p> : null}
                    {planned(r)}
                  </div>
                  {route(r)}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {reviewing ? <BulkDialog w={w} rows={rows} chosen={chosen} managerId={target === NOBODY ? null : target} drafts={drafts} onClose={() => setReviewing(false)} onAdded={(id) => { setReviewing(false); setPicked(new Set()); setTarget(""); openChange(id); }} /> : null}
    </div>
  );
}

function BulkDialog({ w, rows, chosen, managerId, drafts, onClose, onAdded }: { w: Workspace; rows: AssignmentRow[]; chosen: string[]; managerId: string | null; drafts: ChangeSetView[]; onClose: () => void; onAdded: (id: string) => void }) {
  const change = useChange();
  const [draftId, setDraftId] = useState(drafts[0]?.id ?? "");
  const draft = drafts.find((d) => d.id === draftId);
  const today = todayIsoDate();
  const on = draft && draft.effectiveOn > today ? draft.effectiveOn : today;
  const { lines, already, self } = bulkLines(w.positions, chosen, managerId);
  const boss = w.positions.find((p) => p.id === managerId);
  const moved = new Set(lines.map((l) => l.positionId));
  const ownLine = [...new Set(rows.filter((r) => r.positionId && moved.has(r.positionId) && r.source !== "POSITION").map((r) => r.name))];
  const clash = w.planned.filter((p) => p.id !== draftId && p.positionIds.some((id) => moved.has(id)));
  // Judged with what the draft already holds, as it will take effect together.
  const together = [...(draft?.lines ?? []).filter((l) => !moved.has(l.positionId)).map((l) => ({ positionId: l.positionId, from: l.from, reportsToPositionId: l.to })), ...lines];
  return (
    <ImpactDialog
      title={`Move ${lines.length} ${lines.length === 1 ? "position" : "positions"}`}
      summary={`${lines.length === 1 ? "It" : "They"} will report to ${boss ? seatName(boss) : "nobody"}. Nothing changes until the draft is ${w.approveReportingChanges ? "approved" : "put into effect"}.`}
      change={{ kind: "LINES", lines: together, on, ...(draft ? { changeSetId: draft.id } : {}) }}
      pending={change.pending}
      error={change.error}
      hideConfirm={lines.length === 0}
      confirmLabel="Add to draft"
      onClose={onClose}
      onConfirm={() => change.run(() => addLinesToDraft({ id: draftId || null, lines: lines.map(({ positionId, reportsToPositionId }) => ({ positionId, reportsToPositionId })), title: newDraftTitle() }), (r) => { if (r.ok) onAdded(r.id); })}
      extra={
        <div className="space-y-2 border-t border-border pt-3">
          {self ? <p className="text-warning-ink">{boss ? seatName(boss) : "It"} is left out: a position can&apos;t report to itself.</p> : null}
          {already ? <p className="text-muted-foreground">{already} of the chosen positions already {already === 1 ? "reports" : "report"} there, so {already === 1 ? "it is" : "they are"} left out.</p> : null}
          {ownLine.length ? <p className="text-warning-ink">{ownLine.join(", ")} {ownLine.length === 1 ? "has" : "have"} an own reporting line or rule, which stays. Only the position moves.</p> : null}
          {clash.map((p) => <p key={p.id} className="text-warning-ink">{`"${p.title}" already moves some of these on ${formatDisplayDate(p.on)}.`}</p>)}
          {drafts.length ? <label className="flex flex-wrap items-center gap-2"><span className="font-medium">Draft</span><select value={draftId} onChange={(e) => setDraftId(e.target.value)} className="min-w-0 max-w-full flex-1">{drafts.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}<option value="">New draft</option></select></label> : null}
          <p className="text-muted-foreground">You choose the first day in the draft, on the Changes tab.</p>
        </div>
      }
    />
  );
}
