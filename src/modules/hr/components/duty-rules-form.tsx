"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useChange } from "@/src/modules/governance/components/use-change";
import { saveDutyRules } from "@/src/modules/hr/actions/manage-duty-sign-offs";
import { MAX_OTHER_LEAVE_DAYS } from "@/src/modules/hr/lib/duty-sign-off";

type Rules = { on: boolean; vacation: boolean; otherLeaveDays: number; contracts: boolean; popup: boolean };

export function DutyRulesForm({ current, canChange }: { current: Rules; canChange: boolean }) {
  const change = useChange();
  const [form, setForm] = useState({ ...current, otherLeaveDays: String(current.otherLeaveDays) });
  const set = (to: Partial<typeof form>) => setForm((was) => ({ ...was, ...to }));
  const box = (name: "on" | "vacation" | "contracts" | "popup", label: string, hint: string, disabled = false) => (
    <label className="flex items-start gap-3">
      <input type="checkbox" name={name} className="mt-0.5 size-4" checked={form[name]} disabled={disabled} onChange={(e) => set({ [name]: e.target.checked })} />
      <span><span className="block font-medium text-heading">{label}</span><span className="block text-muted-foreground">{hint}</span></span>
    </label>
  );
  return (
    <form className="text-sm" data-testid="duty-rules" onSubmit={(event) => { event.preventDefault(); change.run(() => saveDutyRules({ ...form, otherLeaveDays: Number(form.otherLeaveDays) })); }}>
      <fieldset className="space-y-4" disabled={!canChange || change.pending}>
        {box("on", "Ask for duty forms", "The form starts by itself on the first day back from leave, or the first day of the contract.")}
        <div className="space-y-4 border-l border-border pl-6">
          {box("vacation", "After vacation leave", "Any length.", !form.on)}
          <label className="block space-y-1"><span className="block font-medium text-heading">After other leave of at least this many working days</span><Input type="number" name="otherLeaveDays" className="w-24" min={0} max={MAX_OTHER_LEAVE_DAYS} step={1} required disabled={!form.on} value={form.otherLeaveDays} onChange={(e) => set({ otherLeaveDays: e.target.value })} /><span className="block text-muted-foreground">Sick, personal and other leave. 0 means never.</span></label>
          {box("contracts", "For new and renewed contracts", "Amendments, extensions and salary changes don't need one.", !form.on)}
          {box("popup", "Ask on every page until it is signed", "The employee can't use the app until they sign, or say they are not back yet.", !form.on)}
        </div>
        {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
        {canChange ? <Button type="submit">{change.pending ? "Saving…" : "Save"}</Button> : <p className="text-muted-foreground">Someone who manages leave can change this.</p>}
      </fieldset>
    </form>
  );
}
