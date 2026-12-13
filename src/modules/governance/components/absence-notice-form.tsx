"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { sendAbsenceNotice, withdrawAbsenceNotice } from "@/src/modules/governance/actions/absence-notice";
import { useChange } from "@/src/modules/governance/components/use-change";

/** Report an absence, for yourself or (with `people`) for someone else. */
export function AbsenceNoticeForm({ people, today, reasons }: { people: { id: string; name: string }[] | null; today: string; reasons: { id: string; name: string }[] }) {
  const router = useRouter();
  const change = useChange();
  const [form, setForm] = useState({ employeeId: "", kind: "", from: today, to: "", note: "" });
  const set = (part: Partial<typeof form>) => setForm((f) => ({ ...f, ...part }));
  return (
    <form className={cn("max-w-xl space-y-4 text-sm", people && "rounded-xl border border-border bg-card p-5")} data-testid="absence-form" onSubmit={(e) => { e.preventDefault(); change.run(() => sendAbsenceNotice({ ...form, employeeId: people ? form.employeeId : null }), (r) => { if (r.ok) router.push(`/people/leave/absences/${r.noticeId}`); }); }}>
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
      {people ? <div><label htmlFor="absence-who" className="font-medium">Who is absent</label><select id="absence-who" required className="mt-1.5 w-full" value={form.employeeId} onChange={(e) => set({ employeeId: e.target.value })}><option value="">Choose a person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div> : null}
      <div><label htmlFor="absence-why" className="font-medium">Reason</label><select id="absence-why" required className="mt-1.5 w-full" value={form.kind} onChange={(e) => set({ kind: e.target.value })}><option value="">Choose a reason</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="absence-from" className="font-medium">First day absent</label><Input id="absence-from" type="date" required className="mt-1.5" value={form.from} onChange={(e) => set({ from: e.target.value })} /></div>
        <div><label htmlFor="absence-to" className="font-medium">Last day, if known</label><Input id="absence-to" type="date" min={form.from} className="mt-1.5" value={form.to} onChange={(e) => set({ to: e.target.value })} /></div>
      </div>
      <div><label htmlFor="absence-note" className="font-medium">Note (optional)</label><Textarea id="absence-note" rows={3} maxLength={500} className="mt-1.5" value={form.note} aria-describedby="absence-note-hint" onChange={(e) => set({ note: e.target.value })} /><p id="absence-note-hint" className="mt-1 text-xs text-muted-foreground">The officers on the route can read this. Leave out medical details.</p></div>
      <Button type="submit" disabled={change.pending || !form.kind || !form.from || (people != null && !form.employeeId)}>{change.pending ? "Sending…" : "Send notice"}</Button>
    </form>
  );
}

export function WithdrawNoticeButton({ noticeId }: { noticeId: string }) {
  const change = useChange();
  return <div>{change.error ? <p role="alert" className="mb-2 text-sm text-destructive">{change.error}</p> : null}<Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => withdrawAbsenceNotice(noticeId))}>Withdraw this notice</Button></div>;
}
