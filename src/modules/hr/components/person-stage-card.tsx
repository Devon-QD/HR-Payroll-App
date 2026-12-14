"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDate } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { setOnboardingStanding } from "@/src/modules/hr/actions/onboarding-standing";
import { OffboardingStartDialog } from "@/src/modules/hr/components/offboarding-start-dialog";
import { StartOnboardingDialog, type StartOnboardingProps } from "@/src/modules/hr/components/start-onboarding-dialog";
import type { OnboardingStandingView } from "@/src/modules/hr/data/get-onboarding-standing";
import type { PersonStage } from "@/src/modules/hr/lib/person-to-do";
import { NOT_ASSESSED_LABEL, STANDING_LABEL, STANDINGS } from "@/src/modules/hr/lib/registration";

/** Where they are now, and the one menu for what can be started from here. */
export function PersonStageCard({ stage, standing, onboarding, exitTemplates }: {
  stage: PersonStage;
  standing: OnboardingStandingView;
  onboarding: StartOnboardingProps;
  exitTemplates: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState<"onboarding" | "leaving" | "standing" | null>(null);
  const { employeeId } = onboarding;
  const left = stage.kind === "LEFT";
  const leaving = stage.kind === "LEAVING";
  const close = () => setOpen(null);
  const recorded = [
    standing.added ? `Added as: ${standing.added}.` : null,
    standing.by && standing.at ? `Recorded by ${standing.by} on ${formatDisplayDate(standing.at)}.` : null,
    standing.note || null,
  ].filter(Boolean).join(" ");
  return (
    <CalmCard title={stage.title}>
      <div className="flex flex-wrap items-start justify-between gap-3 text-sm" data-testid="person-stage" data-stage={stage.kind}>
        <div className="min-w-0 flex-1 basis-60 space-y-1 text-muted-foreground">
          {left ? <p>If they come back, their old record is used and nothing on it is lost.</p> : (
            <>
              {stage.dates ? <p>{stage.dates}</p> : null}
              <p>Onboarding: <span data-testid="onboarding-standing">{standing.label}</span></p>
              {recorded ? <p className="text-xs">{recorded}</p> : null}
            </>
          )}
        </div>
        {left ? (
          <Button variant="outline" nativeButton={false} render={<Link href={`/people/employees/new?returning=${employeeId}`} />}>Bring them back</Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="outline" />}>Actions <ChevronDown aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {standing.open || leaving ? null : <DropdownMenuItem onClick={() => setOpen("onboarding")}>Start onboarding</DropdownMenuItem>}
              <DropdownMenuItem onClick={() => setOpen("standing")}>Record where onboarding stands</DropdownMenuItem>
              {leaving ? null : <><DropdownMenuSeparator /><DropdownMenuItem onClick={() => setOpen("leaving")}>Start leaving process</DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {open === "standing" ? <StandingForm employeeId={employeeId} view={standing} onDone={close} /> : null}
      {left ? null : (
        <>
          <StartOnboardingDialog {...onboarding} open={open === "onboarding"} onOpenChange={(next) => setOpen(next ? "onboarding" : null)} />
          <OffboardingStartDialog employeeId={employeeId} open={open === "leaving"} onOpenChange={(next) => setOpen(next ? "leaving" : null)} navigateOnSuccess={false} templates={exitTemplates} />
        </>
      )}
    </CalmCard>
  );
}

function StandingForm({ employeeId, view, onDone }: { employeeId: string; view: OnboardingStandingView; onDone: () => void }) {
  const change = useChange();
  const [standing, setStanding] = useState<string>(view.standing);
  const [note, setNote] = useState(view.note);
  return (
    <form className="mt-4 border-t border-border pt-4 text-sm" onSubmit={(event) => { event.preventDefault(); change.run(() => setOnboardingStanding(employeeId, standing, note), onDone); }}>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <FieldLabel htmlFor="onboarding-standing">Their onboarding</FieldLabel>
          <select id="onboarding-standing" value={standing} onChange={(event) => setStanding(event.target.value)} className="mt-1.5 flex h-9 rounded-lg border border-input bg-card px-3 text-sm">
            <option value="">{NOT_ASSESSED_LABEL}</option>
            {STANDINGS.map((s) => <option key={s} value={s}>{STANDING_LABEL[s]}</option>)}
          </select>
        </div>
        {standing ? (
          <div className="min-w-52 flex-1">
            <FieldLabel htmlFor="onboarding-standing-note">Note</FieldLabel>
            <Input id="onboarding-standing-note" className="mt-1.5" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
          </div>
        ) : null}
        <Button type="submit" disabled={change.pending}>Save</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      {change.error ? <p role="alert" className="mt-2 text-destructive">{change.error}</p> : null}
    </form>
  );
}
