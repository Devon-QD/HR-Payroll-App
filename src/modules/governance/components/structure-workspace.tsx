"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Pencil, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { todayIsoDate } from "@/src/lib/today";
import { addExtraPosition, endExtraPosition, saveJobClassification, setPositionDetails } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { Workspace } from "@/src/modules/governance/data/workspace";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
type Class = { id: string | null; code: string; name: string; grade: string; managementLevel: string };

/** Departments inside departments, their positions, and what each position is classed as. */
export function StructureWorkspace({ workspace: w, canEdit }: { workspace: Workspace; canEdit: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [klass, setKlass] = useState<Class | null>(null);
  const [extra, setExtra] = useState({ employeeId: "", from: todayIsoDate(), to: "" });
  const change = useChange();
  const children = useMemo(() => {
    const ids = new Set(w.departments.map((d) => d.id));
    const map = new Map<string | null, Workspace["departments"]>();
    for (const d of w.departments) { const k = d.parentId && ids.has(d.parentId) ? d.parentId : null; map.set(k, [...(map.get(k) ?? []), d]); }
    return map;
  }, [w.departments]);
  const seat = w.positions.find((p) => p.id === picked);
  const person = (id: string) => w.people.find((p) => p.id === id);
  const twice = new Set(w.positions.filter((p, i) => w.positions.some((q, j) => i !== j && q.title === p.title && q.departmentId === p.departmentId && q.isActive && p.isActive) && !p.code).map((p) => p.id));

  const branch = (parent: string | null, depth: number): React.ReactNode => (children.get(parent) ?? []).map((d) => {
    const seats = w.positions.filter((p) => p.departmentId === d.id);
    return (
      <details key={d.id} open={depth < 2} className="group/dep">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded-md px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 text-muted-foreground transition-transform duration-nav group-open/dep:rotate-90" aria-hidden />
          <span className="font-medium">{d.name}</span>
          <span className="text-xs text-muted-foreground">{count(seats.filter((s) => s.isActive).length, "position", "positions")} · {count(w.people.filter((p) => p.departmentId === d.id).length, "person", "people")}{d.minimumOnDuty != null ? ` · at least ${d.minimumOnDuty} at work` : ""}</span>
          {!d.managerPositionId ? <Badge variant="warning">No head</Badge> : null}
          <Link href={`/people/structure/departments/${d.id}`} className="ml-auto text-xs text-primary underline-offset-4 hover:underline">Open department</Link>
        </summary>
        <div className="ml-4 border-l border-border pl-3">
          <ul>
            {seats.map((p) => {
              const names = p.holderIds.map((h) => person(h)?.name).filter(Boolean);
              const level = w.classifications.find((c) => c.id === p.classificationId);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => { setPicked(p.id); change.clear(); }} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40">
                    <span className="min-w-52">{p.title}{p.code ? <span className="ml-2 font-mono text-xs text-muted-foreground">{p.code}</span> : null}</span>
                    <span className="text-muted-foreground">{names.join(", ") || "Vacant"}</span>
                    {level ? <Badge variant="outline">{level.name}</Badge> : null}
                    {p.isHead ? <Badge>Head</Badge> : null}
                    {!p.isActive ? <Badge variant="secondary">Not in use</Badge> : !names.length ? <Badge variant="warning">Vacant</Badge> : null}
                    {twice.has(p.id) ? <Badge variant="warning">Needs a position number</Badge> : null}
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
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-heading">Departments and positions</h2>{canEdit ? <div className="ml-auto flex gap-2"><Button nativeButton={false} size="sm" variant="outline" render={<Link href="/people/structure/departments/new" />}><Plus />Department</Button><Button nativeButton={false} size="sm" variant="outline" render={<Link href="/people/structure/positions/new" />}><Plus />Position</Button></div> : null}</div>
        <div className="rounded-xl border border-border bg-card p-2">{branch(null, 0)}</div>
      </section>
      <section className="space-y-2">
        <div className="flex items-center gap-2"><h2 className="font-semibold text-heading">Job classifications</h2>{canEdit ? <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => { change.clear(); setKlass({ id: null, code: "", name: "", grade: "", managementLevel: "" }); }}><Plus />Add</Button> : null}</div>
        <p className="text-xs text-muted-foreground">The management level (1 is the top) is how an equivalent manager is found when an officer is away.</p>
        {w.classifications.length ? <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">{w.classifications.map((c) => <li key={c.id} className="flex items-center gap-2 px-3 py-2"><span className="min-w-0 flex-1"><span className="block font-medium">{c.name}</span><span className="text-xs text-muted-foreground">{[c.code, c.grade, c.managementLevel ? `Level ${c.managementLevel}` : "No level", count(w.positions.filter((p) => p.classificationId === c.id).length, "position", "positions")].filter(Boolean).join(" · ")}</span></span>{canEdit ? <Button type="button" size="icon-sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => { change.clear(); setKlass({ id: c.id, code: c.code, name: c.name, grade: c.grade ?? "", managementLevel: c.managementLevel ? String(c.managementLevel) : "" }); }}><Pencil /></Button> : null}</li>)}</ul> : <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">None yet.</p>}
      </section>

      <Drawer open={seat != null} onOpenChange={(o) => { if (!o) setPicked(null); }} title={seat?.title} description={seat?.code ?? "No position number"}>
        {seat ? (
          <div className="space-y-5 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="seat-class" className="block font-medium">Classification</label><select id="seat-class" className="mt-1.5 w-full" disabled={!canEdit || change.pending} value={seat.classificationId ?? ""} onChange={(e) => change.run(() => setPositionDetails({ positionIds: [seat.id], classificationId: e.target.value || null }))}><option value="">Not classed</option>{w.classifications.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div><label htmlFor="seat-place" className="block font-medium">Location</label><select id="seat-place" className="mt-1.5 w-full" disabled={!canEdit || change.pending} value={seat.locationId ?? ""} onChange={(e) => change.run(() => setPositionDetails({ positionIds: [seat.id], locationId: e.target.value || null }))}><option value="">Not set</option>{w.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
            </div>
            <section className="space-y-2">
              <h3 className="font-semibold text-heading">Who holds it</h3>
              {seat.holderIds.length ? <ul className="divide-y divide-border rounded-lg border border-border">{seat.holderIds.map((h) => { const p = person(h); const second = p?.secondaryPositionIds.includes(seat.id); return <li key={h} className="flex items-center gap-2 px-3 py-2"><span className="flex-1">{p?.name ?? "Former employee"}</span>{second ? <Badge variant="info">Extra position</Badge> : p?.isActing ? <Badge variant="info">Acting</Badge> : null}{second && canEdit ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => endExtraPosition({ employeeId: h, positionId: seat.id }))}>End</Button> : null}</li>; })}</ul> : <p className="text-muted-foreground">Vacant</p>}
            </section>
            {canEdit && seat.isActive ? (
              <section className="space-y-3 rounded-lg border border-border p-3">
                <h3 className="font-semibold text-heading">Give someone this as an extra position</h3>
                <select aria-label="Employee" className="w-full" value={extra.employeeId} onChange={(e) => setExtra({ ...extra, employeeId: e.target.value })}><option value="">Choose an employee</option>{w.people.filter((p) => !p.isBoard && !seat.holderIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <div className="grid grid-cols-2 gap-2"><Input aria-label="First day" type="date" value={extra.from} onChange={(e) => setExtra({ ...extra, from: e.target.value })} /><Input aria-label="Last day, optional" type="date" value={extra.to} min={extra.from} onChange={(e) => setExtra({ ...extra, to: e.target.value })} /></div>
                <Button type="button" size="sm" disabled={!extra.employeeId || change.pending} onClick={() => change.run(() => addExtraPosition({ employeeId: extra.employeeId, positionId: seat.id, from: extra.from, to: extra.to || null }), () => setExtra({ employeeId: "", from: todayIsoDate(), to: "" }))}>Add</Button>
              </section>
            ) : null}
            <div className="flex flex-wrap gap-2"><Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/structure/positions/${seat.id}`} />}>Open position</Button><Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/governance/chart?view=positions&focus=${seat.id}`} />}>Show on the chart</Button></div>
          </div>
        ) : null}
      </Drawer>
      <Drawer open={klass != null} onOpenChange={(o) => { if (!o) setKlass(null); }} title={klass?.id ? "Edit classification" : "Add classification"} footer={<><Button type="button" variant="outline" onClick={() => setKlass(null)}>Cancel</Button><Button type="button" disabled={change.pending || !klass?.code.trim() || !klass.name.trim()} onClick={() => klass && change.run(() => saveJobClassification({ ...klass, managementLevel: klass.managementLevel ? Number(klass.managementLevel) : null }), () => setKlass(null))}>Save</Button></>}>
        {klass ? (
          <div className="space-y-4 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            {([["code", "Code"], ["name", "Name"], ["grade", "Grade (optional)"]] as const).map(([k, text]) => <div key={k}><label htmlFor={`class-${k}`} className="font-medium">{text}</label><Input id={`class-${k}`} className="mt-1.5" value={klass[k]} onChange={(e) => setKlass({ ...klass, [k]: e.target.value })} /></div>)}
            <div><label htmlFor="class-level" className="block font-medium">Management level</label><Input id="class-level" type="number" min={1} max={20} className="mt-1.5 w-28" value={klass.managementLevel} onChange={(e) => setKlass({ ...klass, managementLevel: e.target.value })} /></div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
