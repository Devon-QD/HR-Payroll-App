"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useChange } from "@/src/modules/governance/components/use-change";
import { callBackToWork, cancelDutyForm, deleteDutyForm, reopenDutyForm, saveDutyStep, sayNotBack, startDutyForm, startEarlyReturn, withdrawCallBack, type DutyStep } from "@/src/modules/hr/actions/manage-duty-sign-offs";

const ErrorLine = ({ children }: { children: string | null }) => (children ? <p role="alert" className="text-sm text-destructive">{children}</p> : null);

/** One step: the day, a note, and one button. */
export function DutyStepForm({ id, step, day, note = "", min, max, askDay = true, dayLabel, noteLabel, noteRequired = false, agree, button }: {
  id: string; step: DutyStep; day: string; note?: string; min: string; max: string; askDay?: boolean; dayLabel: string; noteLabel: string; noteRequired?: boolean; /** A statement to tick before signing. */ agree?: string; button: string;
}) {
  const change = useChange();
  const [form, setForm] = useState({ day, note, agreed: false });
  const set = (to: Partial<typeof form>) => setForm((was) => ({ ...was, ...to }));
  const needsNote = noteRequired || (step === "CONFIRM" && form.day !== day);
  return (
    <form className="space-y-4 text-sm" data-testid={`duty-${step.toLowerCase()}`} onSubmit={(event) => { event.preventDefault(); change.run(() => saveDutyStep({ id, step, day: form.day, note: form.note })); }}>
      {askDay ? <label className="block space-y-1"><span className="block font-medium">{dayLabel}</span><Input type="date" name="day" className="max-w-48" required min={min} max={max} value={form.day} onChange={(e) => set({ day: e.target.value })} /></label> : null}
      <label className="block space-y-1"><span className="block font-medium">{step === "CONFIRM" && needsNote ? "Why the day is different" : noteLabel}{needsNote ? "" : " (if any)"}</span><Textarea name="note" rows={2} maxLength={1000} required={needsNote} value={form.note} onChange={(e) => set({ note: e.target.value })} /></label>
      {agree ? <label className="flex items-start gap-2"><input type="checkbox" name="agree" required className="mt-0.5 size-4" checked={form.agreed} onChange={(e) => set({ agreed: e.target.checked })} /><span>{agree}</span></label> : null}
      <ErrorLine>{change.error}</ErrorLine>
      <Button type="submit" disabled={change.pending}>{change.pending ? "Saving…" : button}</Button>
    </form>
  );
}

const ASIDES = {
  NOT_BACK: { open: "They are not at work", label: "What you know (if anything)", required: false, button: "Tell HR", run: (id: string, text: string) => sayNotBack({ id, note: text }) },
  NOT_BACK_SELF: { open: "I'm not back at work yet", label: "When you expect to be back, and why", required: true, button: "Tell HR and my supervisor", run: (id: string, text: string) => sayNotBack({ id, note: text }) },
  NOT_STARTED_SELF: { open: "I haven't started work yet", label: "When you expect to start, and why", required: true, button: "Tell HR and my supervisor", run: (id: string, text: string) => sayNotBack({ id, note: text }) },
  CANCEL: { open: "Not needed", label: "Why it is not needed", required: true, button: "Cancel this form", run: (id: string, text: string) => cancelDutyForm({ id, reason: text }) },
  REOPEN: { open: "Start again", label: "Why it is started again", required: true, button: "Start again", run: (id: string, text: string) => reopenDutyForm({ id, reason: text }) },
  DELETE: { open: "Delete", label: "Why it is deleted", required: true, button: "Delete this form", run: (id: string, text: string) => deleteDutyForm({ id, reason: text }) },
} as const;

/** A quieter choice that opens a short note first. */
export function DutyAside({ id, kind }: { id: string; kind: keyof typeof ASIDES }) {
  const router = useRouter();
  const change = useChange();
  const [note, setNote] = useState<string | null>(null);
  const aside = ASIDES[kind];
  const deletionAllowed = useRecordDeletionAllowed();
  // Settings → Security switches: no Delete while deleting is off.
  if (kind === "DELETE" && !deletionAllowed) return null;
  if (note == null) return <Button type="button" variant="outline" onClick={() => setNote("")}>{aside.open}</Button>;
  return (
    <form className="w-full space-y-3 text-sm" onSubmit={(event) => { event.preventDefault(); change.run(() => aside.run(id, note), () => { setNote(null); if (kind === "DELETE") router.push("/people/leave/duty"); }); }}>
      <label className="block space-y-1"><span className="block font-medium">{aside.label}</span><Textarea name="reason" rows={2} maxLength={1000} required={aside.required} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <ErrorLine>{change.error}</ErrorLine>
      <div className="flex flex-wrap gap-2"><Button type="submit" variant={kind === "DELETE" ? "destructive" : "default"} disabled={change.pending}>{change.pending ? "Saving…" : aside.button}</Button><Button type="button" variant="ghost" disabled={change.pending} onClick={() => { setNote(null); change.clear(); }}>Back</Button></div>
    </form>
  );
}

/** On approved leave that is still running. Opens the form to sign. */
export function EarlyReturnButton({ leaveRequestId, own }: { leaveRequestId: string; own: boolean }) {
  const router = useRouter();
  const change = useChange();
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" disabled={change.pending} data-testid="duty-early-return" onClick={() => change.run(() => startEarlyReturn(leaveRequestId), (result) => { if (result.id) router.push(`/me/duty/${result.id}`); })}>{own ? "I'm back early" : "They are back early"}</Button>
      <ErrorLine>{change.error}</ErrorLine>
    </div>
  );
}

/** On approved leave that is running: ask them back on a day. */
export function CallBackForm({ leaveRequestId, min, max }: { leaveRequestId: string; min: string; max: string }) {
  const change = useChange();
  const [form, setForm] = useState<{ day: string; reason: string } | null>(null);
  if (!form) return <Button type="button" variant="outline" data-testid="duty-call-back" onClick={() => setForm({ day: min, reason: "" })}>Call back to work</Button>;
  return (
    <form className="w-full space-y-3 text-sm" data-testid="duty-call-back-form" onSubmit={(event) => { event.preventDefault(); change.run(() => callBackToWork({ leaveRequestId, ...form }), () => setForm(null)); }}>
      <label className="block space-y-1"><span className="block font-medium">The day they are needed</span><Input type="date" name="day" className="max-w-48" required min={min} max={max} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} /></label>
      <label className="block space-y-1"><span className="block font-medium">Why they are needed</span><Textarea name="reason" rows={2} maxLength={1000} required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
      <p className="text-muted-foreground">They are told now, and sign a resumption of duty that day. Once their return is confirmed, the leave ends and the days they did not take go back to their balance. If they go back on leave afterwards, they ask for the remaining days as new leave.</p>
      <ErrorLine>{change.error}</ErrorLine>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={change.pending}>{change.pending ? "Saving…" : "Call back to work"}</Button><Button type="button" variant="ghost" disabled={change.pending} onClick={() => { setForm(null); change.clear(); }}>Back</Button></div>
    </form>
  );
}

export function WithdrawCallBackButton({ id }: { id: string }) {
  const change = useChange();
  return <div className="space-y-2"><Button type="button" variant="outline" disabled={change.pending} onClick={() => change.run(() => withdrawCallBack({ id }))}>No longer needed back</Button><ErrorLine>{change.error}</ErrorLine></div>;
}

/** HR starts a form that the rules did not start. */
export function StartDutyButton({ subject, label }: { subject: { leaveRequestId: string } | { contractId: string }; label: string }) {
  const router = useRouter();
  const change = useChange();
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" disabled={change.pending} data-testid="duty-start" onClick={() => change.run(() => startDutyForm(subject), (result) => { if (result.id) router.push(`/me/duty/${result.id}`); })}>{label}</Button>
      <ErrorLine>{change.error}</ErrorLine>
    </div>
  );
}
