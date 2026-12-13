"use client";

import Link from "next/link";
import { useState } from "react";
import { UserCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { setOnboardingStanding, startPartialOnboarding } from "@/src/modules/hr/actions/onboarding-standing";
import { RequirementPicker } from "@/src/modules/hr/components/requirement-picker";
import type { OnboardingStandingView } from "@/src/modules/hr/data/get-onboarding-standing";
import { NOT_ASSESSED_LABEL, STANDING_LABEL, STANDINGS } from "@/src/modules/hr/lib/registration";

/** What HR says about someone's onboarding, and asking only for what is missing. */
export function OnboardingStandingCard({ employeeId, view, missing, leaving }: {
  employeeId: string;
  view: OnboardingStandingView;
  /** Requirements the modules report as outstanding now. */
  missing: string[];
  leaving: boolean;
}) {
  const change = useChange();
  const [mode, setMode] = useState<"view" | "edit" | "ask">("view");
  const [standing, setStanding] = useState(view.standing as string);
  const [note, setNote] = useState(view.note);
  const [keys, setKeys] = useState(missing);
  const close = () => setMode("view");

  if (view.left) {
    return (
      <CalmCard icon={UserCheck} title="No longer works here">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground">If they come back, their old record is used and nothing on it is lost.</p>
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/people/employees/new?returning=${employeeId}`} />}>Bring them back</Button>
        </div>
      </CalmCard>
    );
  }
  return (
    <CalmCard icon={UserCheck} title="Onboarding" meta={<span className="text-sm text-muted-foreground" data-testid="onboarding-standing">{view.label}</span>}>
      <div className="space-y-3 text-sm">
        {view.by || view.added || view.note ? (
          <p className="text-muted-foreground">
            {[view.added ? `Added as: ${view.added}.` : null, view.by && view.at ? `Recorded by ${view.by} on ${formatDisplayDate(view.at)}.` : null, view.note || null].filter(Boolean).join(" ")}
          </p>
        ) : null}
        {mode === "view" ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setMode("edit")}>{view.standing ? "Change" : "Say where it stands"}</Button>
            {view.open || leaving ? null : <Button variant="outline" size="sm" onClick={() => setMode("ask")}>Ask for what is missing</Button>}
          </div>
        ) : null}
        {mode === "edit" ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1"><span className="block text-xs text-muted-foreground">Their onboarding</span>
              <select value={standing} onChange={(e) => setStanding(e.target.value)} className="flex h-9 rounded-lg border border-input bg-card px-3 text-sm">
                <option value="">{NOT_ASSESSED_LABEL}</option>
                {STANDINGS.map((s) => <option key={s} value={s}>{STANDING_LABEL[s]}</option>)}
              </select>
            </label>
            {standing ? <label className="min-w-52 flex-1 space-y-1"><span className="block text-xs text-muted-foreground">Note</span><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label> : null}
            <Button size="sm" disabled={change.pending} onClick={() => change.run(() => setOnboardingStanding(employeeId, standing, note), close)}>Save</Button>
            <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
          </div>
        ) : null}
        {mode === "ask" ? (
          <div className="space-y-3">
            <p className="text-muted-foreground">What each module reports as missing is ticked. Each one closes by itself once it is done.</p>
            <RequirementPicker ticked={keys} onChange={setKeys} />
            <div className="flex gap-2">
              <Button size="sm" disabled={change.pending || keys.length === 0} onClick={() => change.run(() => startPartialOnboarding(employeeId, keys), close)}>Start onboarding for these</Button>
              <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
            </div>
          </div>
        ) : null}
        {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
      </div>
    </CalmCard>
  );
}
