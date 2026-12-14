"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/src/components/ui/field";
import { useChange } from "@/src/modules/governance/components/use-change";
import { startEmployeeOnboarding } from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { startPartialOnboarding } from "@/src/modules/hr/actions/onboarding-standing";
import { RequirementPicker } from "@/src/modules/hr/components/requirement-picker";

export type StartOnboardingProps = {
  employeeId: string;
  /** Requirements the modules report as outstanding now. */
  missing: string[];
  templates: { id: string; name: string }[];
  /** From their contract, else the hire date. */
  startDate: string | null;
  newStarter: boolean;
};

const WAYS = {
  FULL: { label: "The full checklist", hint: "For somebody starting now. Tasks come from a template." },
  MISSING: { label: "Only what is missing", hint: "For somebody who already works here. One task for each thing you tick." },
} as const;

/** One place to start onboarding, whole or in part. */
export function StartOnboardingDialog({ open, onOpenChange, ...props }: StartOnboardingProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 p-6 sm:max-w-lg" showCloseButton>
        <DialogHeader>
          <DialogTitle className="text-lg">Start onboarding</DialogTitle>
          <DialogDescription>The tasks are then listed on Joining and leaving, and whoever has to do one is told.</DialogDescription>
        </DialogHeader>
        {open ? <StartForm {...props} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function StartForm({ employeeId, missing, templates, startDate, newStarter, onDone }: StartOnboardingProps & { onDone: () => void }) {
  const change = useChange();
  const [way, setWay] = useState<keyof typeof WAYS>(newStarter || missing.length === 0 ? "FULL" : "MISSING");
  const [keys, setKeys] = useState(missing);
  const [date, setDate] = useState(startDate ?? "");
  const [template, setTemplate] = useState("");

  const start = async () => {
    if (way === "MISSING") return startPartialOnboarding(employeeId, keys);
    const data = new FormData();
    data.set("employeeId", employeeId);
    data.set("proposedStartDate", date);
    data.set("templateId", template);
    const result = await startEmployeeOnboarding({ status: "idle", message: "" }, data);
    return { ok: result.status === "success", message: result.message };
  };

  return (
    <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); change.run(start, onDone); }}>
      <fieldset className="space-y-2.5">
        <legend className="sr-only">What should it cover?</legend>
        {(Object.keys(WAYS) as (keyof typeof WAYS)[]).map((key) => (
          <label key={key} className="flex items-start gap-2.5 text-sm">
            <input type="radio" name="way" value={key} checked={way === key} onChange={() => { change.clear(); setWay(key); }} className="mt-0.5 size-4 shrink-0 accent-primary" />
            <span><span className="font-medium">{WAYS[key].label}</span><span className="block text-muted-foreground">{WAYS[key].hint}</span></span>
          </label>
        ))}
      </fieldset>
      {way === "FULL" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="onboarding-start">First day</FieldLabel>
            <Input id="onboarding-start" type="date" className="mt-1.5" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div>
            <FieldLabel htmlFor="onboarding-template">Template</FieldLabel>
            <select id="onboarding-template" className="mt-1.5 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm" value={template} onChange={(event) => setTemplate(event.target.value)}>
              <option value="">The one that matches</option>
              {templates.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-sm text-muted-foreground">What is missing now is ticked. Each task closes by itself once it is done.</p>
          <RequirementPicker ticked={keys} onChange={setKeys} />
        </div>
      )}
      {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      <DialogFooter className="-mx-6 -mb-6 mt-1">
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={change.pending || (way === "MISSING" && keys.length === 0)}>{change.pending ? "Starting…" : "Start onboarding"}</Button>
      </DialogFooter>
    </form>
  );
}
