"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useChange } from "@/src/modules/governance/components/use-change";
import { cancelDutyForm, reopenDutyForm, saveDutyStep, sayNotBack, startEarlyReturn, type DutyStep } from "@/src/modules/hr/actions/manage-duty-sign-offs";

const ErrorLine = ({ children }: { children: string | null }) => (children ? <p role="alert" className="text-sm text-destructive">{children}</p> : null);

/** One step: the day, a note, and one button. */
export function DutyStepForm({ id, step, day, min, max, askDay = true, dayLabel, noteLabel, noteRequired = false, agree, button }: {
  id: string; step: DutyStep; day: string; min: string; max: string; askDay?: boolean; dayLabel: string; noteLabel: string; noteRequired?: boolean; /** A statement to tick before signing. */ agree?: string; button: string;
}) {
  const change = useChange();
  const [form, setForm] = useState({ day, note: "", agreed: false });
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
  CANCEL: { open: "Not needed", label: "Why it is not needed", required: true, button: "Cancel this form", run: (id: string, text: string) => cancelDutyForm({ id, reason: text }) },
  REOPEN: { open: "Start again", label: "Why it is started again", required: true, button: "Start again", run: (id: string, text: string) => reopenDutyForm({ id, reason: text }) },
} as const;

/** A quieter choice that opens a short note first. */
export function DutyAside({ id, kind }: { id: string; kind: keyof typeof ASIDES }) {
  const change = useChange();
  const [note, setNote] = useState<string | null>(null);
  const aside = ASIDES[kind];
  if (note == null) return <Button type="button" variant="outline" onClick={() => setNote("")}>{aside.open}</Button>;
  return (
    <form className="w-full space-y-3 text-sm" onSubmit={(event) => { event.preventDefault(); change.run(() => aside.run(id, note), () => setNote(null)); }}>
      <label className="block space-y-1"><span className="block font-medium">{aside.label}</span><Textarea name="reason" rows={2} maxLength={1000} required={aside.required} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <ErrorLine>{change.error}</ErrorLine>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={change.pending}>{change.pending ? "Saving…" : aside.button}</Button><Button type="button" variant="ghost" disabled={change.pending} onClick={() => { setNote(null); change.clear(); }}>Back</Button></div>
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
