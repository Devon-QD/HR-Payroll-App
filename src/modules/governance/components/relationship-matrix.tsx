"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Copy, ListTree, Network, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { Modal } from "@/src/components/app/overlays/modal";
import { todayIsoDate } from "@/src/lib/today";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { addRelationshipType, copyRelationships, deleteRelationshipType, previewRoute, renameRelationshipType, resetRelationships, saveRelationships } from "@/src/modules/governance/actions/workspace";
import { ImpactDialog } from "@/src/modules/governance/components/impact-dialog";
import { RouteSteps } from "@/src/modules/governance/components/route-steps";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { MatrixCell, Workspace } from "@/src/modules/governance/data/workspace";
import { SCOPE_LABEL, type ScopeType } from "@/src/modules/governance/lib/model";
import type { ProposedChange, RouteView } from "@/src/modules/governance/services/impact";

export type RuleRow = { id: string; context: string; scope: string; target: string; mandatory: boolean; from: string; to: string | null; reason: string | null };
const MAIN = ["administrative", "technical", "functional", "leave.vacation", "leave.sick", "leave.personal"];

type Editing = { scopeType: ScopeType; scopeIds: string[]; contextCode: string; officer: string; from: string; to: string; reason: string; mandatory: boolean };

export function RelationshipMatrix({ workspace: w, rules, canEdit, employee }: { workspace: Workspace; rules: RuleRow[]; canEdit: boolean; employee: string | null }) {
  const people = useMemo(() => w.people.filter((p) => !p.isBoard), [w.people]);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [only, setOnly] = useState<"all" | "exceptions" | "problems">("all");
  const [columns, setColumns] = useState<string[]>(MAIN);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [cell, setCell] = useState<{ employeeId: string; code: string } | null>(employee && people.some((p) => p.id === employee) ? { employeeId: employee, code: "administrative" } : null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [review, setReview] = useState<ProposedChange | null>(null);
  const [copying, setCopying] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [types, setTypes] = useState(false);
  const change = useChange();

  const title = (id: string | null) => w.positions.find((p) => p.id === id);
  const context = (code: string) => w.contexts.find((c) => c.code === code)?.name ?? code;
  const isException = (c: MatrixCell | undefined) => Boolean(c && ((c.source === "RULE" && !c.inherited) || c.source === "PERSON_SETTING" || (c.source === "PERSON_LINE" && !c.inherited)));
  const rows = people.filter((p) => {
    const seat = title(p.positionId);
    const text = `${p.name} ${p.number} ${seat?.title ?? ""} ${seat?.code ?? ""}`.toLowerCase();
    if (query && !text.includes(query.trim().toLowerCase())) return false;
    if (department && p.departmentId !== department) return false;
    const cells = columns.map((c) => w.matrix[p.id]?.[c]);
    if (only === "exceptions") return cells.some(isException);
    if (only === "problems") return cells.some((c, i) => c?.status === "CONFLICT" || (c?.status === "NONE" && (columns[i] === "administrative" || columns[i]!.startsWith("leave"))));
    return true;
  });
  const edit = (scopeIds: string[], contextCode: string, scopeType: ScopeType = "EMPLOYEE") => setEditing({ scopeType, scopeIds, contextCode, officer: "", from: todayIsoDate(), to: "", reason: "", mandatory: false });
  const officerOf = (value: string) => ({ targetPositionId: value.startsWith("p:") ? value.slice(2) : null, targetUserId: value.startsWith("u:") ? value.slice(2) : null });
  const scopeIds = (e: Editing): (string | null)[] => (e.scopeType === "ORGANIZATION" ? [null] : e.scopeIds);
  const toggle = (id: string) => setPicked((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const person = cell ? people.find((p) => p.id === cell.employeeId) : undefined;
  const current = cell ? w.matrix[cell.employeeId]?.[cell.code] : undefined;
  const choices = (type: ScopeType) => type === "DEPARTMENT" ? w.departments.map((d) => ({ id: d.id, name: d.name })) : type === "POSITION" ? w.positions.filter((p) => p.isActive).map((p) => ({ id: p.id, name: `${p.title}${p.code ? ` (${p.code})` : ""}` })) : type === "CLASSIFICATION" ? w.classifications.filter((c) => c.isActive).map((c) => ({ id: c.id, name: c.name })) : type === "LOCATION" ? w.locations : people.map((p) => ({ id: p.id, name: p.name }));

  return (
    <div className="space-y-4" data-testid="relationship-matrix">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Find an employee or position" placeholder="Find an employee or position" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />
        <select aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}><option value="">All departments</option>{w.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select aria-label="Show" value={only} onChange={(e) => setOnly(e.target.value as typeof only)}><option value="all">Everyone</option><option value="exceptions">Exceptions only</option><option value="problems">Not set or in conflict</option></select>
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-md border border-border bg-card px-3 py-1.5 text-sm">Columns ({columns.length})</summary>
          <div className="absolute z-20 mt-1 max-h-80 w-72 space-y-1 overflow-auto rounded-xl border border-border bg-card p-3 shadow-overlay">
            {w.contexts.map((c) => <label key={c.code} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={columns.includes(c.code)} onChange={() => setColumns((list) => list.includes(c.code) ? list.filter((x) => x !== c.code) : w.contexts.map((x) => x.code).filter((x) => x === c.code || list.includes(x)))} />{c.name}</label>)}
          </div>
        </details>
        {canEdit ? (
          <div className="ml-auto flex flex-wrap gap-2">
            {picked.size ? <Button type="button" size="sm" onClick={() => edit([...picked], "leave.vacation")}><Pencil />Set officer for {picked.size}</Button> : null}
            <Button type="button" size="sm" variant="outline" onClick={() => edit([w.departments[0]?.id ?? ""], "leave", "DEPARTMENT")}><Plus />Add rule</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}><Plus />Add type</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { change.clear(); setTypes(true); }}><ListTree />Types</Button>
          </div>
        ) : null}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>Plain: inherited</span><span className="text-primary">Blue edge: an exception for this person</span><span className="text-warning-ink">Amber: not set or in conflict</span><span>{rows.length} of {people.length} people</span></p>

      <div className="max-h-[68dvh] overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-20 min-w-60 border-b border-r border-border bg-muted px-3 py-2 text-left font-medium">
                <span className="flex items-center gap-2">{canEdit ? <input type="checkbox" aria-label="Choose everyone shown" checked={rows.length > 0 && rows.every((r) => picked.has(r.id))} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /> : null}Employee</span>
              </th>
              {columns.map((c) => <th key={c} scope="col" className="sticky top-0 z-10 min-w-48 border-b border-border bg-muted px-3 py-2 text-left font-medium">{context(c)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const seat = title(p.positionId);
              return (
                <tr key={p.id}>
                  <th scope="row" className="sticky left-0 z-10 border-b border-r border-border bg-card px-3 py-2 text-left font-normal">
                    <span className="flex items-start gap-2">
                      {canEdit ? <input type="checkbox" className="mt-1" aria-label={`Choose ${p.name}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} /> : null}
                      <span className="min-w-0"><span className="block font-medium">{p.name}</span><span className="block text-xs text-muted-foreground">{[seat?.title, seat?.code].filter(Boolean).join(" · ") || "No position"}</span></span>
                    </span>
                  </th>
                  {columns.map((code) => {
                    const c = w.matrix[p.id]?.[code];
                    const missing = c?.status === "CONFLICT" || (c?.status === "NONE" && (code === "administrative" || code.startsWith("leave")));
                    return (
                      <td key={code} className="border-b border-border p-0 align-top">
                        <button type="button" onClick={() => setCell({ employeeId: p.id, code })} title={c?.why} className={cn("block size-full border-l-2 border-transparent px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", isException(c) && "border-l-primary bg-tint/40", missing && "bg-warning/10 text-warning-ink", c?.status === "NONE" && !missing && "text-muted-foreground")}>
                          {c?.label ?? "Not set"}{c?.mandatory ? <span className="ml-1 text-xs text-muted-foreground">(mandatory)</span> : null}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">Nobody matches.</p> : null}
      </div>

      {rules.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold text-heading">Rules in force</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="font-medium">{r.context}</span><span>{r.scope}</span><span className="text-muted-foreground">goes to</span><span>{r.target}</span>
                {r.mandatory ? <Badge variant="warning">Mandatory</Badge> : null}
                <span className="text-xs text-muted-foreground">From {r.from}{r.to ? ` to ${r.to}` : ""}{r.reason ? ` · ${r.reason}` : ""}</span>
                {canEdit ? <Button type="button" size="sm" variant="ghost" className="ml-auto" disabled={change.pending} onClick={() => change.run(() => resetRelationships([r.id]))}><RotateCcw />End</Button> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {change.error && !editing && !review ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}

      <Drawer open={cell != null && !editing} onOpenChange={(o) => { if (!o) setCell(null); }} title={person?.name} description={[title(person?.positionId ?? null)?.title, title(person?.positionId ?? null)?.code].filter(Boolean).join(" · ")}>
        {cell && person && current ? (
          <div className="space-y-5 text-sm">
            <div>
              <label htmlFor="rel-type" className="text-xs text-muted-foreground">Relationship</label>
              <select id="rel-type" value={cell.code} onChange={(e) => setCell({ ...cell, code: e.target.value })} className="mt-1 w-full">{w.contexts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium">{current.label}</p>
              <p className="mt-1 text-muted-foreground">{current.why}</p>
              <p className="mt-2 flex flex-wrap gap-2">{current.status === "FOUND" ? <Badge variant={isException(current) ? "default" : "secondary"}>{isException(current) ? "Exception" : "Inherited"}</Badge> : <Badge variant="warning">{current.status === "CONFLICT" ? "Conflict" : "Not set"}</Badge>}{current.mandatory ? <Badge variant="warning">Mandatory</Badge> : null}{current.from ? <Badge variant="outline">From {current.from}{current.to ? ` to ${current.to}` : ""}</Badge> : null}</p>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => edit([person.id], cell.code)}><Pencil />Set an exception</Button>
                {current.ruleId && isException(current) ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => resetRelationships([current.ruleId!]))}><RotateCcw />Reset to inherited</Button> : null}
                <Button type="button" size="sm" variant="outline" onClick={() => { setCopying(person.id); setCell(null); }}><Copy />Copy exceptions to others</Button>
              </div>
            ) : null}
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            {cell.code.startsWith("leave") ? <RoutePreview key={`${person.id}${cell.code}`} employeeId={person.id} requestType={cell.code === "leave" ? "leave.vacation" : cell.code} /> : null}
            <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/structure?view=context:${cell.code}&focus=${person.id}`} />}><Network />Show on the chart</Button>
          </div>
        ) : null}
      </Drawer>

      <Drawer
        open={editing != null && !review}
        onOpenChange={(o) => { if (!o) { setEditing(null); change.clear(); } }}
        title={editing?.scopeType === "EMPLOYEE" ? `Set the officer for ${editing.scopeIds.length === 1 ? people.find((p) => p.id === editing.scopeIds[0])?.name : `${editing.scopeIds.length} people`}` : "Add a rule"}
        description="The current setting is ended and kept in history. You see the effect before it is saved."
        footer={<><Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button type="button" disabled={!editing?.officer || !editing.from} onClick={() => editing && setReview({ kind: "RULES", rules: scopeIds(editing).map((scopeId) => ({ kind: "RELATIONSHIP", contextCode: editing.contextCode, scopeType: editing.scopeType, scopeId, ...officerOf(editing.officer), templateId: null, isMandatory: editing.mandatory })) })}>Review effect</Button></>}
      >
        {editing ? (
          <div className="space-y-4 text-sm">
            {editing.scopeType !== "EMPLOYEE" || editing.scopeIds.length === 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="rule-scope" className="block font-medium">Applies to</label><select id="rule-scope" className="mt-1.5 w-full" value={editing.scopeType} onChange={(e) => { const t = e.target.value as ScopeType; setEditing({ ...editing, scopeType: t, scopeIds: [choices(t)[0]?.id ?? ""] }); }}>{(["ORGANIZATION", "LOCATION", "DEPARTMENT", "CLASSIFICATION", "POSITION"] as const).map((t) => <option key={t} value={t}>{SCOPE_LABEL[t]}</option>)}</select></div>
                {editing.scopeType !== "ORGANIZATION" ? <div><label htmlFor="rule-which" className="block font-medium">Which one</label><select id="rule-which" className="mt-1.5 w-full" value={editing.scopeIds[0]} onChange={(e) => setEditing({ ...editing, scopeIds: [e.target.value] })}>{choices(editing.scopeType).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div> : null}
              </div>
            ) : null}
            <div><label htmlFor="rule-context" className="block font-medium">Relationship</label><select id="rule-context" className="mt-1.5 w-full" value={editing.contextCode} onChange={(e) => setEditing({ ...editing, contextCode: e.target.value })}>{w.contexts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
            <div><label htmlFor="rule-officer" className="block font-medium">Officer</label>
              <select id="rule-officer" className="mt-1.5 w-full" value={editing.officer} onChange={(e) => setEditing({ ...editing, officer: e.target.value })}>
                <option value="">Choose</option>
                <optgroup label="Position (whoever holds it)">{w.positions.filter((p) => p.isActive).map((p) => <option key={p.id} value={`p:${p.id}`}>{p.title}{p.code ? ` (${p.code})` : ""}{p.holderIds.length ? `, ${p.holderIds.map((h) => w.people.find((x) => x.id === h)?.name).filter(Boolean).join(", ")}` : ", vacant"}</option>)}</optgroup>
                <optgroup label="One person">{w.users.map((u) => <option key={u.id} value={`u:${u.id}`}>{u.name}</option>)}</optgroup>
              </select>
              <p className="mt-1 text-xs text-muted-foreground">Choose a position where you can, so the rule still works when the person changes.</p></div>
            <div className="grid gap-3 sm:grid-cols-2"><div><label htmlFor="rule-from" className="block font-medium">First day</label><Input id="rule-from" type="date" className="mt-1.5" value={editing.from} onChange={(e) => setEditing({ ...editing, from: e.target.value })} /></div><div><label htmlFor="rule-to" className="block font-medium">Last day (optional)</label><Input id="rule-to" type="date" className="mt-1.5" value={editing.to} min={editing.from} onChange={(e) => setEditing({ ...editing, to: e.target.value })} /></div></div>
            {editing.scopeType !== "EMPLOYEE" ? <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={editing.mandatory} onChange={(e) => setEditing({ ...editing, mandatory: e.target.checked })} /><span>Mandatory<span className="block text-xs text-muted-foreground">Exceptions for single people cannot override it.</span></span></label> : null}
            <div><label htmlFor="rule-reason" className="block font-medium">Reason</label><Textarea id="rule-reason" rows={2} className="mt-1.5" value={editing.reason} onChange={(e) => setEditing({ ...editing, reason: e.target.value })} /></div>
          </div>
        ) : null}
      </Drawer>
      {review && editing ? <ImpactDialog title={`${context(editing.contextCode)}: review the effect`} summary={`For ${editing.scopeType === "EMPLOYEE" ? `${editing.scopeIds.length} ${editing.scopeIds.length === 1 ? "person" : "people"}` : editing.scopeType === "ORGANIZATION" ? "the whole organisation" : choices(editing.scopeType).find((c) => c.id === editing.scopeIds[0])?.name}, from ${editing.from}.`} change={review} pending={change.pending} error={change.error} onClose={() => { setReview(null); change.clear(); }} onConfirm={() => change.run(() => saveRelationships({ contextCode: editing.contextCode, scopeType: editing.scopeType, scopeIds: scopeIds(editing), ...officerOf(editing.officer), mandatory: editing.mandatory, from: editing.from, to: editing.to || null, reason: editing.reason }), () => { setReview(null); setEditing(null); setPicked(new Set()); })} /> : null}
      {copying ? <CopyDialog people={people} from={copying} pending={change.pending} error={change.error} onClose={() => { setCopying(null); change.clear(); }} onCopy={(ids) => change.run(() => copyRelationships({ fromEmployeeId: copying, toEmployeeIds: ids, from: todayIsoDate() }), () => setCopying(null))} /> : null}
      {types ? <TypesDialog workspace={w} rules={rules} onClose={() => { setTypes(false); change.clear(); }} /> : null}
      {adding ? <AddTypeDialog contexts={w.contexts} pending={change.pending} error={change.error} onClose={() => { setAdding(false); change.clear(); }} onAdd={(v) => change.run(() => addRelationshipType(v), () => setAdding(false))} /> : null}
    </div>
  );
}

function RoutePreview({ employeeId, requestType }: { employeeId: string; requestType: string }) {
  const [route, setRoute] = useState<RouteView | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="space-y-2">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setBusy(true); previewRoute({ employeeId, requestType }).then(setRoute, () => setRoute(null)).finally(() => setBusy(false)); }}>{busy ? "Working out…" : "Preview the approval route"}</Button>
      {route ? <RouteSteps route={route} /> : null}
    </section>
  );
}

function CopyDialog({ people, from, pending, error, onClose, onCopy }: { people: Workspace["people"]; from: string; pending: boolean; error: string | null; onClose: () => void; onCopy: (ids: string[]) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title={`Copy ${people.find((p) => p.id === from)?.name}'s exceptions`} description="The chosen people get the same officers from today. What they have now is kept in history." footer={<><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" disabled={!ids.length || pending} onClick={() => onCopy(ids)}>Copy to {ids.length}</Button></>}>
      <div className="space-y-2 text-sm">{error ? <p role="alert" className="text-destructive">{error}</p> : null}<div className="max-h-72 space-y-1 overflow-auto">{people.filter((p) => p.id !== from).map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" checked={ids.includes(p.id)} onChange={() => setIds((l) => (l.includes(p.id) ? l.filter((x) => x !== p.id) : [...l, p.id]))} />{p.name}</label>)}</div></div>
    </Modal>
  );
}

function AddTypeDialog({ contexts, pending, error, onClose, onAdd }: { contexts: Workspace["contexts"]; pending: boolean; error: string | null; onClose: () => void; onAdd: (v: { name: string; parentCode: string | null; description: string }) => void }) {
  const [v, set] = useState({ name: "", parentCode: "", description: "" });
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title="Add a relationship type" description="For example, project reporting for one programme, or another kind of request." footer={<><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" disabled={!v.name.trim() || pending} onClick={() => onAdd({ ...v, parentCode: v.parentCode || null })}>Add type</Button></>}>
      <div className="space-y-3 text-sm">
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <div><label htmlFor="type-name" className="block font-medium">Name</label><Input id="type-name" className="mt-1.5" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></div>
        <div><label htmlFor="type-parent" className="block font-medium">When nobody is set, use</label><select id="type-parent" className="mt-1.5 w-full" value={v.parentCode} onChange={(e) => set({ ...v, parentCode: e.target.value })}><option value="">Nothing (leave it blank)</option>{contexts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
      </div>
    </Modal>
  );
}

/** The relationship types: built-in ones are fixed; ones added here can be renamed or deleted. */
function TypesDialog({ workspace: w, rules, onClose }: { workspace: Workspace; rules: RuleRow[]; onClose: () => void }) {
  const change = useChange();
  const deletionAllowed = useRecordDeletionAllowed();
  const [confirm, confirmDialog] = useConfirm();
  const [renaming, setRenaming] = useState<{ code: string; name: string; description: string } | null>(null);
  const custom = new Set(w.customTypes.map((t) => t.code));
  const nameOf = (code: string | null) => (code ? w.contexts.find((c) => c.code === code)?.name ?? code : null);
  const remove = async (t: Workspace["customTypes"][number]) => {
    const used = rules.filter((r) => r.context === t.name).length;
    const children = w.customTypes.filter((c) => c.parentCode === t.code).length;
    const ok = await confirm({
      title: `Delete "${t.name}"?`,
      description: used || children
        ? `It is still used (${[used ? `${used} ${used === 1 ? "rule" : "rules"} in force` : null, children ? `${children} ${children === 1 ? "type falls" : "types fall"} back to it` : null].filter(Boolean).join(", ")}). Nothing will be deleted until those are ended or changed.`
        : "It is removed for good. The change is kept in the audit trail.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) change.run(() => deleteRelationshipType(t.code));
  };
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} size="md" title="Relationship types" description="Built-in types are fixed. Types added here can be renamed, or deleted while nothing uses them." footer={<Button type="button" variant="outline" onClick={onClose}>Close</Button>}>
      <div className="space-y-3 text-sm">
        {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
        <ul className="max-h-[50dvh] divide-y divide-border overflow-auto rounded-lg border border-border">
          {w.contexts.map((c) => {
            const t = custom.has(c.code) ? w.customTypes.find((x) => x.code === c.code)! : null;
            return (
              <li key={c.code} className="flex flex-wrap items-center gap-2 px-3 py-2">
                {renaming?.code === c.code ? (
                  <div className="w-full space-y-2">
                    <label htmlFor="type-rename" className="block font-medium">New name</label>
                    <Input id="type-rename" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} />
                    <label htmlFor="type-about" className="block font-medium">What it is for (optional)</label>
                    <Input id="type-about" value={renaming.description} onChange={(e) => setRenaming({ ...renaming, description: e.target.value })} />
                    <div className="flex gap-2">
                      <Button type="button" size="sm" disabled={change.pending || !renaming.name.trim()} onClick={() => change.run(() => renameRelationshipType(renaming), () => setRenaming(null))}>{change.pending ? "Saving…" : "Save name"}</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setRenaming(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{t ? (nameOf(c.parentCode) ? `Added here · when nobody is set, uses ${nameOf(c.parentCode)}` : "Added here") : "Built in"}</span>
                    </span>
                    {t ? (
                      <>
                        <Button type="button" size="sm" variant="ghost" onClick={() => { change.clear(); setRenaming({ code: t.code, name: t.name, description: t.description ?? "" }); }}><Pencil />Rename</Button>
                        {deletionAllowed ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => void remove(t)}><Trash2 />Delete</Button> : null}
                      </>
                    ) : null}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {confirmDialog}
    </Modal>
  );
}
