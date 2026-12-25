"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { recordProbationDecisionAction } from "@/src/modules/hr/actions/manage-probation-decision";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { ProbationAuthorityFields } from "@/src/modules/hr/components/probation-authority-fields";
import { extensionPresets, type ProbationOutcome } from "@/src/modules/hr/lib/probation-decision";
import { ERROR, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";

const CHOICES: { value: ProbationOutcome; title: string; detail: string }[] = [
  { value: "CONFIRM", title: "Confirm appointment", detail: "Continue on this contract. Nothing else changes." },
  { value: "EXTEND", title: "Extend probation", detail: "Set a new probation end date." },
  { value: "END", title: "Do not continue", detail: "Set the last working day." },
];

const SUBMIT: Record<ProbationOutcome, string> = {
  CONFIRM: "Confirm appointment",
  EXTEND: "Extend probation",
  END: "Record last day",
};

/** How it went, said after the person's name. */
const DONE_WORD: Record<ProbationOutcome, string> = {
  CONFIRM: "confirmed",
  EXTEND: "probation extended",
  END: "last day recorded",
};

export function ProbationDecisionForm({
  contract,
  probationText,
  canUseRegistry,
  today,
  reviews,
  variant = "page",
  onDone,
}: {
  /** "panel": Home's side panel — no page frame, one column, the button at the end. */
  variant?: "page" | "panel";
  /** Called after a successful save, with how it went, instead of opening the contract. */
  onDone?: (word: string) => void;
  /** What the probation plan found, when there is one. */
  reviews?: React.ReactNode;
  contract: {
    id: string;
    employeeId: string;
    employeeName: string;
    employeeNumber: string;
    startDate: string;
    endDate: string | null;
    probationEndDate: string;
    updatedAt: string;
  };
  probationText: string;
  canUseRegistry: boolean;
  today: string;
}) {
  const router = useRouter();
  const contractHref = `/people/employees/${contract.employeeId}/contracts/${contract.id}`;
  const [outcome, setOutcome] = useState<ProbationOutcome | null>(null);
  const [newEnd, setNewEnd] = useState("");
  // Never suggest a day already gone: saving one closes the contract at once.
  const [lastDay, setLastDay] = useState(contract.probationEndDate > today ? contract.probationEndDate : today);
  const [state, dispatch, pending] = useToastAction(
    recordProbationDecisionAction,
    { status: "idle", message: "" },
    (result) => {
      if (result.status !== "success") return;
      if (onDone) onDone(outcome ? DONE_WORD[outcome] : "saved");
      else router.push(contractHref);
    },
  );
  const errors = state.status === "error" ? state.fieldErrors : undefined;
  const presets = extensionPresets(contract.probationEndDate, contract.endDate).filter((row) => row.date >= today);

  const panel = variant === "panel";
  const submit = (
    <Button type="submit" variant={outcome === "END" ? "destructive" : "default"} disabled={pending || !outcome}>
      {pending ? "Saving…" : outcome ? SUBMIT[outcome] : "Save decision"}
    </Button>
  );
  const fields = (
    <>
        {state.status === "error" ? (
          <p role="alert" className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive">
            {state.message}
          </p>
        ) : null}

        {reviews}

        <fieldset>
          <legend className="mb-3 text-[0.9375rem] font-semibold text-heading">What was decided?</legend>
          <div className={cn("grid gap-3", !panel && "md:grid-cols-3")}>
            {CHOICES.map((choice, index) => (
              <label
                key={choice.value}
                data-option={index + 1}
                data-option-pick
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border border-input bg-card p-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  outcome === choice.value && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="outcome"
                  value={choice.value}
                  checked={outcome === choice.value}
                  onChange={() => setOutcome(choice.value)}
                  className="mt-1"
                  required
                />
                <span>
                  <span className="block text-sm font-medium">{choice.title}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{choice.detail}</span>
                </span>
              </label>
            ))}
          </div>
          {errors?.outcome ? <span className={ERROR}>{errors.outcome}</span> : null}
        </fieldset>

        {outcome ? (
          <section className={cn("grid gap-5", !panel && "md:grid-cols-2")}>
            {outcome === "EXTEND" ? (
              <div>
                <label className={LABEL}>
                  New probation end
                  <Input
                    name="newProbationEndDate"
                    type="date"
                    value={newEnd}
                    onChange={(event) => setNewEnd(event.target.value)}
                    min={contract.probationEndDate > today ? contract.probationEndDate : today}
                    max={contract.endDate ?? undefined}
                    className="mt-1.5 h-10"
                    required
                  />
                </label>
                {errors?.newProbationEndDate ? <span className={ERROR}>{errors.newProbationEndDate}</span> : null}
                {presets.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {presets.map((preset) => (
                      <Button
                        key={preset.months}
                        type="button"
                        size="sm"
                        variant={newEnd === preset.date ? "default" : "outline"}
                        onClick={() => setNewEnd(preset.date)}
                      >
                        {preset.months} month{preset.months === 1 ? "" : "s"}
                      </Button>
                    ))}
                  </div>
                ) : null}
                {contract.endDate ? (
                  <span className={HINT}>The contract ends {formatDisplayDate(contract.endDate)}.</span>
                ) : null}
              </div>
            ) : null}

            {outcome === "END" ? (
              <div>
                <label className={LABEL}>
                  Last working day
                  <Input
                    name="lastWorkingDay"
                    type="date"
                    value={lastDay}
                    onChange={(event) => setLastDay(event.target.value)}
                    min={contract.startDate}
                    max={contract.endDate ?? undefined}
                    className="mt-1.5 h-10"
                    required
                  />
                </label>
                {errors?.lastWorkingDay ? <span className={ERROR}>{errors.lastWorkingDay}</span> : null}
                <span className={HINT}>
                  {lastDay && lastDay < today
                    ? "This day has passed, so the contract closes as soon as you save."
                    : "The contract stays active until this day, then closes by itself."}{" "}
                  Pay for the final month is worked out to this day. Keep the person&apos;s status Active until the final
                  pay is done, then finish their exit.
                </span>
              </div>
            ) : null}

            <label className={cn(LABEL, !panel && "md:col-span-2")}>
              {outcome === "CONFIRM" ? (
                <>
                  Comment <span className="font-normal text-muted-foreground">(optional)</span>
                </>
              ) : (
                "Reason"
              )}
              <Textarea name="reason" rows={3} maxLength={2000} className="mt-1.5" required={outcome !== "CONFIRM"} />
              {errors?.reason ? <span className={ERROR}>{errors.reason}</span> : null}
            </label>
          </section>
        ) : null}

        {outcome ? (
          <section>
            <h2 className="text-[0.9375rem] font-semibold text-heading">Authority</h2>
            <p className="mt-1 mb-4 text-sm text-muted-foreground">
              The Note, Board decision or letter that approves this. You can leave it blank and add it later.
            </p>
            <ProbationAuthorityFields fieldErrors={errors} canUseRegistry={canUseRegistry} today={today} />
          </section>
        ) : null}
    </>
  );

  if (panel) {
    return (
      <form onSubmit={submitKeepingValues(dispatch)} data-testid="probation-decision-form" className="grid gap-5">
        <input type="hidden" name="contractId" value={contract.id} />
        <input type="hidden" name="updatedAt" value={contract.updatedAt} />
        {fields}
        <div className="flex justify-end">{submit}</div>
      </form>
    );
  }

  return (
    <form onSubmit={submitKeepingValues(dispatch)} data-testid="probation-decision-form">
      <PageShell>
        <input type="hidden" name="contractId" value={contract.id} />
        <input type="hidden" name="updatedAt" value={contract.updatedAt} />
        <PeoplePageHeader
          title="Probation decision"
          description={`${contract.employeeName} · ${contract.employeeNumber} · ${probationText}`}
          actions={<FormPageActions cancelHref={contractHref}>{submit}</FormPageActions>}
        />
        {fields}
      </PageShell>
    </form>
  );
}
