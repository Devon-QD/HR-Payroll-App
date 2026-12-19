"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { deleteJobClassification, saveJobClassification, setJobClassificationActive } from "@/src/modules/governance/actions/workspace";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { Workspace } from "@/src/modules/governance/data/workspace";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
type Class = { id: string | null; code: string; name: string; grade: string; managementLevel: string };

export type StructureActions = { openPosition: (positionId: string) => void; editDepartment: (departmentId: string) => void; newPosition: (departmentId: string) => void };

/** Departments inside departments, their positions, and what each position is classed as. */
export function StructureWorkspace({ workspace: w, canEdit, focus, openPosition, editDepartment, newPosition }: { workspace: Workspace; canEdit: boolean; /** The department a link asked for. */ focus: string | null } & StructureActions) {
  const [klass, setKlass] = useState<Class | null>(null);
  const change = useChange();
  const deletionAllowed = useRecordDeletionAllowed();
  const [confirm, confirmDialog] = useConfirm();
  const removeClass = async (c: Workspace["classifications"][number]) => {
    const used = w.positions.filter((p) => p.classificationId === c.id).length;
    if (used) {
      // In use: explain, and offer the switch instead.
      const off = await confirm({
        title: `"${c.name}" can't be deleted yet`,
        description: `${count(used, "position uses", "positions use")} it. Give ${used === 1 ? "it" : "them"} another classification first${c.isActive ? ", or switch this one off so it leaves the lists." : "."}`,
        confirmLabel: c.isActive ? "Switch it off" : "OK",
      });
      if (off && c.isActive) change.run(() => setJobClassificationActive({ id: c.id, active: false }));
      return;
    }
    const ok = await confirm({
      title: `Delete "${c.name}"?`,
      description: "It is removed from the list for good. The change is kept in the audit trail.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) change.run(() => deleteJobClassification(c.id));
  };
  const children = useMemo(() => {
    const ids = new Set(w.departments.map((d) => d.id));
    const map = new Map<string | null, Workspace["departments"]>();
    for (const d of w.departments) { const k = d.parentId && ids.has(d.parentId) ? d.parentId : null; map.set(k, [...(map.get(k) ?? []), d]); }
    return map;
  }, [w.departments]);
  const seat = (id: string | null) => w.positions.find((p) => p.id === id);
  const person = (id: string) => w.people.find((p) => p.id === id);
  // A linked department opens with everything above it.
  const inside = new Set<string>();
  for (let id = focus; id && !inside.has(id); id = w.departments.find((d) => d.id === id)?.parentId ?? null) inside.add(id);
  const twice = new Set(w.positions.filter((p, i) => w.positions.some((q, j) => i !== j && q.title === p.title && q.departmentId === p.departmentId && q.isActive && p.isActive) && !p.code).map((p) => p.id));

  const branch = (parent: string | null, depth: number): React.ReactNode => (children.get(parent) ?? []).map((d) => {
    const seats = w.positions.filter((p) => p.departmentId === d.id);
    return (
      <details key={d.id} id={`department-${d.id}`} open={depth < 2 || inside.has(d.id)} className="group/dep">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded-md px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 text-muted-foreground transition-transform duration-nav group-open/dep:rotate-90" aria-hidden />
          <span className="font-medium">{d.name}</span>
          <span className="text-xs text-muted-foreground">{count(seats.filter((s) => s.isActive).length, "position", "positions")} · {count(w.people.filter((p) => p.departmentId === d.id).length, "person", "people")}{d.minimumOnDuty != null ? ` · at least ${d.minimumOnDuty} at work` : ""}</span>
          {!d.managerPositionId ? <Badge variant="warning">No head</Badge> : null}
          <span className="ml-auto"><OverflowMenu label={`Actions for ${d.name}`} items={[{ key: "open", label: "Open department", href: `/people/structure/departments/${d.id}` }, ...(canEdit ? [{ key: "position", label: "New position", onSelect: () => newPosition(d.id) }, { key: "edit", label: "Edit department", onSelect: () => editDepartment(d.id) }] : [])]} /></span>
        </summary>
        <div className="ml-4 border-l border-border pl-3">
          <ul>
            {seats.map((p) => {
              const names = p.holderIds.map((h) => person(h)?.name).filter(Boolean);
              const boss = seat(p.reportsToPositionId);
              const own = p.holderIds.flatMap((h) => { const who = person(h), line = w.matrix[h]?.administrative; return who?.ownLine && who.positionId === p.id && line?.positionId && line.positionId !== p.reportsToPositionId ? [`${who.name} reports to ${line.label}`] : []; });
              const level = w.classifications.find((c) => c.id === p.classificationId);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => openPosition(p.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40">
                    <span className="min-w-52">{p.title}{p.code ? <span className="ml-2 font-mono text-xs text-muted-foreground">{p.code}</span> : null}</span>
                    <span className="text-muted-foreground">{names.join(", ") || (p.isGovernance ? "Board seat" : "Vacant")}</span>
                    {level ? <Badge variant="outline">{level.name}</Badge> : null}
                    {p.isHead ? <Badge>Head</Badge> : null}
                    {!p.isActive ? <Badge variant="secondary">Not in use</Badge> : !names.length && !p.isGovernance ? <Badge variant="warning">Vacant</Badge> : null}
                    {twice.has(p.id) ? <Badge variant="warning">Needs a position number</Badge> : null}
                    {p.isGovernance ? null : <span className="ml-auto text-right text-xs text-muted-foreground">{boss ? `Reports to ${boss.title}` : "No manager set"}{own.map((line) => <span key={line} className="block text-foreground">{line}</span>)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {branch(d.id, depth + 1)}
        </div>
      </details>
    );
  });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-heading">Departments and positions</h2></div>
        <div className="rounded-xl border border-border bg-card p-2">{branch(null, 0)}</div>
      </section>
      <section className="space-y-2">
        <div className="flex items-center gap-2"><h2 className="font-semibold text-heading">Job classifications</h2>{canEdit ? <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => { change.clear(); setKlass({ id: null, code: "", name: "", grade: "", managementLevel: "" }); }}><Plus />Add</Button> : null}</div>
        <p className="text-xs text-muted-foreground">The management level (1 is the top) is how an equivalent manager is found when an officer is away. Switched off: it leaves the lists, and positions that have it keep it.</p>
        {change.error && !klass ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
        {w.classifications.length ? <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">{w.classifications.map((c) => <li key={c.id} className="flex items-center gap-2 px-3 py-2"><span className="min-w-0 flex-1"><span className="block font-medium">{c.name}</span><span className="text-xs text-muted-foreground">{[c.code, c.grade, c.managementLevel ? `Level ${c.managementLevel}` : "No level", count(w.positions.filter((p) => p.classificationId === c.id).length, "position", "positions")].filter(Boolean).join(" · ")}</span></span>{!c.isActive ? <Badge variant="secondary">Switched off</Badge> : null}{canEdit ? <OverflowMenu label={`Actions for ${c.name}`} items={[{ key: "edit", label: "Edit", onSelect: () => { change.clear(); setKlass({ id: c.id, code: c.code, name: c.name, grade: c.grade ?? "", managementLevel: c.managementLevel ? String(c.managementLevel) : "" }); } }, { key: "active", label: c.isActive ? "Switch off" : "Switch on", disabled: change.pending, onSelect: () => change.run(() => setJobClassificationActive({ id: c.id, active: !c.isActive })) }, ...(deletionAllowed ? [{ key: "delete", label: "Delete", destructive: true, separatorBefore: true, disabled: change.pending, onSelect: () => void removeClass(c) }] : [])]} /> : null}</li>)}</ul> : <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">None yet.</p>}
      </section>

      <Drawer open={klass != null} onOpenChange={(o) => { if (!o) setKlass(null); }} title={klass?.id ? "Edit classification" : "Add classification"} footer={<><Button type="button" variant="outline" onClick={() => setKlass(null)}>Cancel</Button><Button type="button" disabled={change.pending || !klass?.code.trim() || !klass.name.trim()} onClick={() => klass && change.run(() => saveJobClassification({ ...klass, managementLevel: klass.managementLevel ? Number(klass.managementLevel) : null }), () => setKlass(null))}>Save</Button></>}>
        {klass ? (
          <div className="space-y-4 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            {([["code", "Code"], ["name", "Name"], ["grade", "Grade (optional)"]] as const).map(([k, text]) => <div key={k}><label htmlFor={`class-${k}`} className="font-medium">{text}</label><Input id={`class-${k}`} className="mt-1.5" value={klass[k]} onChange={(e) => setKlass({ ...klass, [k]: e.target.value })} /></div>)}
            <div><label htmlFor="class-level" className="block font-medium">Management level</label><Input id="class-level" type="number" min={1} max={20} className="mt-1.5 w-28" value={klass.managementLevel} onChange={(e) => setKlass({ ...klass, managementLevel: e.target.value })} /></div>
          </div>
        ) : null}
      </Drawer>
      {confirmDialog}
    </div>
  );
}
