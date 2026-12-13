"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRightLeft, Route } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { planJobChange, previewJobChange, type ImpactAnswer } from "@/src/modules/hr/actions/manage-job-change";
import { ImpactList } from "@/src/modules/hr/components/impact-list";
import type { JobChangeFormData } from "@/src/modules/hr/data/get-job-changes";
import { JOB_CHANGE_KINDS, placementOf, type JobChangeInput, type JobChangeKind } from "@/src/modules/hr/lib/job-change";

const SELECT = "flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm disabled:opacity-50";
const Field = ({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: React.ReactNode }) => (
  <label className={`min-w-0 space-y-1 text-sm ${wide ? "md:col-span-2" : ""}`}><span className="block font-medium">{label}</span>{children}{hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}</label>
);

/** Plan a move or an extra position. What it would do is shown before it can be sent. */
export function JobChangeForm({ data, start }: { data: JobChangeFormData; start: Partial<JobChangeInput> }) {
  const router = useRouter();
  const change = useChange();
  const { employee, departments } = data;
  const [form, setForm] = useState<JobChangeInput>({ employeeId: employee.id, kind: "TRANSFER", effectiveFrom: "", effectiveTo: "", departmentId: "", positionId: "", reportsToPositionId: "", referenceNumber: "", reason: "", notes: "", ...start });
  const [answer, setAnswer] = useState<{ key: string; result: ImpactAnswer } | null>(null);
  const beside = placementOf(form.kind as JobChangeKind) === "BESIDE";
  const set = (key: keyof JobChangeInput) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((was) => ({ ...was, [key]: event.target.value, ...(key === "departmentId" ? { positionId: "" } : {}) }));

  // Only what the effect depends on; typing a reason does not work it out again.
  const ready = form.effectiveFrom && form.departmentId && (form.positionId || !beside);
  const key = ready ? JSON.stringify([form.kind, form.effectiveFrom, beside ? form.effectiveTo : "", form.departmentId, form.positionId, beside ? "" : form.reportsToPositionId]) : "";
  useEffect(() => {
    if (!key) return;
    let live = true;
    const [kind, effectiveFrom, effectiveTo, departmentId, positionId, reportsToPositionId] = JSON.parse(key) as string[];
    const timer = setTimeout(() => {
      previewJobChange({ employeeId: employee.id, kind: kind!, effectiveFrom: effectiveFrom!, effectiveTo: effectiveTo!, departmentId: departmentId!, positionId: positionId!, reportsToPositionId: reportsToPositionId!, referenceNumber: "", reason: "", notes: "" })
        .then((result) => { if (live) setAnswer({ key, result }); }, () => { if (live) setAnswer({ key, result: { ok: false, message: "The effect could not be worked out. Check your connection and change something to try again." } }); });
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [key, employee.id]);
  const shown = answer?.key === key ? answer.result : null;
  const positions = departments.find((d) => d.id === form.departmentId)?.positions ?? [];

  return (
    <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); change.run(() => planJobChange(form), (result) => { if (result.ok) router.push(`/people/employees/${employee.id}/job-changes/${result.id}`); }); }}>
      {data.planned.length ? (
        <div className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning-ink" role="note">
          {data.planned.map((c) => <p key={c.id}>{c.kind} to {c.place} from {formatDisplayDate(c.from)}: {c.status.toLowerCase()}. <Link href={c.href} className="font-medium underline underline-offset-4">Open</Link></p>)}
        </div>
      ) : null}
      <CalmCard icon={ArrowRightLeft} title="What changes">
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">{employee.name} is now {employee.position}{employee.since ? `, since ${formatDisplayDate(employee.since)}` : ""}.</p>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Kind of change" hint={beside ? "They keep their own position and also hold this one until the last day." : "They leave their position for this one. The old one stays on their history."}>
              <select name="kind" className={SELECT} value={form.kind} onChange={set("kind")}>
                {(["MOVE", "BESIDE"] as const).map((placement) => (
                  <optgroup key={placement} label={placement === "MOVE" ? "A new position" : "For a time, beside their own"}>
                    {Object.entries(JOB_CHANGE_KINDS).filter(([, k]) => k.placement === placement).map(([code, k]) => <option key={code} value={code}>{k.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label={beside ? "First day" : "Takes effect on"} hint="Nothing changes before this day."><Input name="effectiveFrom" type="date" required value={form.effectiveFrom} onChange={set("effectiveFrom")} /></Field>
            {beside ? <Field label="Last day" hint="It ends by itself after this day."><Input name="effectiveTo" type="date" required min={form.effectiveFrom} value={form.effectiveTo} onChange={set("effectiveTo")} /></Field> : null}
            <Field label="Department">
              <select name="departmentId" className={SELECT} required value={form.departmentId} onChange={set("departmentId")}>
                <option value="">Select department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Position">
              <select name="positionId" className={SELECT} required={beside} disabled={!form.departmentId} value={form.positionId} onChange={set("positionId")}>
                <option value="">{beside ? "Select position" : "No position"}</option>
                {positions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </Field>
            {beside ? null : (
              <Field label="Answers to" hint={employee.line ? `They now have their own line to ${employee.line}. It ends unless you choose it here.` : "Leave this unless they should answer to someone else than the position does."}>
                <select name="reportsToPositionId" className={SELECT} disabled={!form.positionId} value={form.reportsToPositionId} onChange={set("reportsToPositionId")}>
                  <option value="">Whoever the position answers to</option>
                  {departments.map((d) => <optgroup key={d.id} label={d.name}>{d.positions.filter((p) => p.id !== form.positionId).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>)}
                </select>
              </Field>
            )}
            <Field label="Letter or reference (if any)"><Input name="referenceNumber" maxLength={200} value={form.referenceNumber} onChange={set("referenceNumber")} /></Field>
            <Field label="Reason" wide><Textarea name="reason" rows={2} required minLength={5} maxLength={2000} value={form.reason} onChange={set("reason")} /></Field>
            <Field label="Notes (if any)" wide><Textarea name="notes" rows={2} maxLength={2000} value={form.notes} onChange={set("notes")} /></Field>
          </div>
        </div>
      </CalmCard>
      <CalmCard icon={Route} title="What it would do">
        <div aria-live="polite" aria-busy={Boolean(ready && !shown)}>
          {!ready ? <p className="text-sm text-muted-foreground">Choose the day{beside ? ", the department and the position" : " and the department"} to see what is affected.</p>
            : !shown ? <div className="space-y-2"><span className="sr-only">Working out the effect</span><Skeleton className="h-4 w-2/3" /><Skeleton className="h-28 w-full" /></div>
            : shown.ok ? <ImpactList rows={shown.rows} /> : <p role="alert" className="text-sm text-destructive">{shown.message}</p>}
        </div>
      </CalmCard>
      {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={change.pending || !shown?.ok}>{change.pending ? "Sending…" : "Send for approval"}</Button>
        <Button variant="ghost" nativeButton={false} render={<Link href={`/people/employees/${employee.id}`} />}>Cancel</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Something else? A new contract, hours or employment type: <Link className="underline underline-offset-4" href={`/people/employees/${employee.id}/contracts`}>Contracts</Link>. Time away: <Link className="underline underline-offset-4" href="/people/leave">Leave</Link>. Pay is changed in Payroll, and signing for someone while they are away is set under Organisation &amp; Governance.
      </p>
    </form>
  );
}
