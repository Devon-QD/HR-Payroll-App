"use client";

import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayIsoDate } from "@/src/lib/today";
import { checkRoutes, previewRoute } from "@/src/modules/governance/actions/workspace";
import { RouteOutcome, RouteSteps } from "@/src/modules/governance/components/route-steps";
import type { RouteCheckOptions } from "@/src/modules/governance/data/route-check";
import type { Workspace } from "@/src/modules/governance/data/workspace";
import { USUAL_FACTS } from "@/src/modules/governance/lib/contexts";
import { withBranch } from "@/src/modules/governance/lib/assignments";
import type { RouteSummary, RouteView } from "@/src/modules/governance/services/impact";

type Asked = { days: string; amount: string; asOf: string; requestType: string; facts: Record<string, string | boolean> };
type Shown = { kind: "one"; employeeId: string; asked: Asked; route: RouteView } | { kind: "many"; asked: Asked; rows: RouteSummary[]; name: string };

const STATE = { OK: null, HELD: "On hold", NONE: "No route" } as const;
const number = (v: string) => (v.trim() === "" ? null : Number(v));

/** Who would sign a request, and why. Nothing is created or sent. */
export function RouteCheck({ workspace: w, options, employee, inUse }: { workspace: Workspace; options: RouteCheckOptions; /** Chosen in the assignments table. */ employee: string | null; /** Leave runs on these workflows. */ inUse: boolean }) {
  const people = w.people.filter((p) => !p.isBoard && (p.status === "ACTIVE" || p.status === "ON_LEAVE")).sort((a, b) => a.name.localeCompare(b.name));
  const [who, setWho] = useState(employee && people.some((p) => p.id === employee) ? `e:${employee}` : "");
  const [form, setForm] = useState<Asked>({ days: "5", amount: "", asOf: todayIsoDate(), requestType: options.types.find((t) => t.code === "leave.vacation")?.code ?? options.types[0]?.code ?? "", facts: Object.fromEntries(options.asks.map((a) => [a.field, a.type === "yesno" ? USUAL_FACTS[a.field] === true : String(USUAL_FACTS[a.field] ?? "")])) });
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState<Extract<Shown, { kind: "many" }> | null>(null);
  const result = useRef<HTMLElement>(null);
  // On a phone the answer is under the form, out of sight.
  useEffect(() => { if (shown && window.innerWidth < 1024) result.current?.scrollIntoView({ block: "start" }); }, [shown]);
  const isLeave = form.requestType.startsWith("leave");
  const seat = (id: string) => w.positions.find((p) => p.id === people.find((x) => x.id === id)?.positionId)?.title;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "This person";

  const send = (a: Asked) => ({ requestType: a.requestType, days: number(a.days), amount: number(a.amount), asOf: a.asOf, facts: Object.fromEntries(Object.entries(a.facts).map(([k, v]) => [k, typeof v === "string" ? number(v) : v])) });
  async function work(job: () => Promise<Shown>) {
    setBusy(true); setError(null);
    try { setShown(await job()); } catch { setShown(null); setError("The route could not be worked out. Check your connection and try again."); } finally { setBusy(false); }
  }
  const one = (employeeId: string, asked: Asked) => work(async () => ({ kind: "one", employeeId, asked, route: await previewRoute({ ...send(asked), employeeId }) }));
  function run() {
    setBack(null);
    if (who.startsWith("e:")) return one(who.slice(2), form);
    const branch = who.startsWith("d:") ? withBranch(w.departments, who.slice(2)) : null;
    const group = people.filter((p) => !branch || (p.departmentId && branch.has(p.departmentId)));
    const name = branch ? w.departments.find((d) => d.id === who.slice(2))?.name ?? "" : "Everyone";
    return work(async () => ({ kind: "many", asked: form, name, rows: await checkRoutes({ ...send(form), employeeIds: group.map((p) => p.id) }) }));
  }

  if (!options.types.length) return <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">No kind of request has a workflow yet. Choose one on the Rules tab of a workflow, then check it here.</p>;
  const rows = shown?.kind === "many" ? [...shown.rows].sort((a, b) => Number(a.state === "OK") - Number(b.state === "OK") || nameOf(a.employeeId).localeCompare(nameOf(b.employeeId))) : [];
  const trouble = rows.filter((r) => r.state !== "OK").length;
  return (
    <div className="grid gap-5 text-sm lg:grid-cols-[22rem_minmax(0,1fr)]" data-testid="route-check">
      <form className="space-y-3 self-start rounded-xl border border-border bg-card p-4" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <div><h2 className="font-semibold text-heading">Check a route</h2><p className="text-muted-foreground">See who would sign a request, and why. Nothing is created or sent.</p></div>
        {isLeave && !inUse ? <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-warning-ink">Leave does not run on these workflows yet. This shows what would happen once it does.</p> : null}
        <label className="block space-y-1.5"><span className="block font-medium">Who asks</span>
          <select required className="w-full" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Choose…</option><option value="all">Everyone</option>
            <optgroup label="Departments">{w.departments.map((d) => <option key={d.id} value={`d:${d.id}`}>{d.name}</option>)}</optgroup>
            <optgroup label="People">{people.map((p) => <option key={p.id} value={`e:${p.id}`}>{p.name}</option>)}</optgroup>
          </select></label>
        <label className="block space-y-1.5"><span className="block font-medium">What for</span><select className="w-full" value={form.requestType} onChange={(e) => setForm({ ...form, requestType: e.target.value })}>{options.types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</select></label>
        <label className="block space-y-1.5"><span className="block font-medium">Sent in on</span><Input type="date" required value={form.asOf} onChange={(e) => setForm({ ...form, asOf: e.target.value })} /><span className="block text-xs text-muted-foreground">Absences, cover, acting and planned reporting changes are judged on this day.</span></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1.5"><span className="block font-medium">Working days</span><Input type="number" min={0.5} step={0.5} value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></label>
          {isLeave ? null : <label className="block space-y-1.5"><span className="block font-medium">Amount (if any)</span><Input type="number" min={0} step="any" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>}
        </div>
        {options.asks.map((a) => a.type === "yesno"
          ? <label key={a.field} className="flex items-center gap-2"><input type="checkbox" checked={form.facts[a.field] === true} onChange={(e) => setForm({ ...form, facts: { ...form.facts, [a.field]: e.target.checked } })} />{a.label}</label>
          : <label key={a.field} className="block space-y-1.5"><span className="block font-medium">{a.label}</span><Input type="number" step="any" value={String(form.facts[a.field] ?? "")} onChange={(e) => setForm({ ...form, facts: { ...form.facts, [a.field]: e.target.value } })} /></label>)}
        <Button type="submit" disabled={busy || !who}>{busy ? "Working out…" : "Check"}</Button>
      </form>
      <section ref={result} aria-live="polite" aria-busy={busy} className="scroll-mt-20 min-w-0 space-y-3">
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        {!shown && !error ? <p className="text-muted-foreground">Choose who asks and what for, then press Check.</p> : null}
        {shown?.kind === "one" ? (
          <>
            {back ? <Button type="button" size="sm" variant="outline" onClick={() => { setShown(back); setBack(null); }}>Back to {back.name}</Button> : null}
            <h2 className="font-semibold text-heading">{nameOf(shown.employeeId)}, {options.types.find((t) => t.code === shown.asked.requestType)?.name}</h2>
            <RouteOutcome route={shown.route} />
            <RouteSteps route={shown.route} />
          </>
        ) : null}
        {shown?.kind === "many" ? (
          <>
            <h2 className="font-semibold text-heading">{shown.name}, {options.types.find((t) => t.code === shown.asked.requestType)?.name}</h2>
            <p>{!rows.length ? "Nobody works here." : trouble ? `${trouble} of ${rows.length} would not get through.` : `All ${rows.length} would reach someone who can sign.`}</p>
            {rows.length ? (
              <ul className="max-h-[68dvh] divide-y divide-border overflow-auto rounded-xl border border-border bg-card">
                {rows.map((r) => (
                  <li key={r.employeeId}>
                    <button type="button" disabled={busy} onClick={() => { setBack(shown); void one(r.employeeId, shown.asked); }} className="grid w-full gap-x-4 gap-y-0.5 px-4 py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 sm:grid-cols-[14rem_1fr_auto]">
                      <span><span className="block font-medium">{nameOf(r.employeeId)}</span><span className="block text-xs text-muted-foreground">{seat(r.employeeId) ?? "No position"}</span></span>
                      <span className="text-muted-foreground">{r.text}</span>
                      {STATE[r.state] ? <Badge variant="warning">{STATE[r.state]}</Badge> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}
