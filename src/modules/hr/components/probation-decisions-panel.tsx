"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatDisplayDate } from "@/src/lib/format";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  updateProbationAuthorityAction,
  withdrawProbationDecisionAction,
  type ProbationFormState,
} from "@/src/modules/hr/actions/manage-probation-decision";
import { ProbationAuthorityFields } from "@/src/modules/hr/components/probation-authority-fields";
import type { ProbationDecisionRecord } from "@/src/modules/hr/data/get-probation-decisions";
import { ERROR, LABEL, useToastAction } from "@/src/modules/registry/components/ui";

const IDLE: ProbationFormState = { status: "idle", message: "" };

function summary(row: ProbationDecisionRecord): string {
  if (row.outcome === "CONFIRM") return "Appointment confirmed";
  if (row.outcome === "EXTEND") {
    const from = row.previousProbationEndDate ? ` from ${formatDisplayDate(row.previousProbationEndDate)}` : "";
    return `Probation extended${from} to ${formatDisplayDate(row.newProbationEndDate!)}`;
  }
  return `Not continuing · last day ${formatDisplayDate(row.lastWorkingDay!)}`;
}

function AuthorityDialog({ row, canUseRegistry, today }: { row: ProbationDecisionRecord; canUseRegistry: boolean; today: string }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(updateProbationAuthorityAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {row.authorityLabel ? "Change authority" : "Add authority"}
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Authority for this decision</DialogTitle>
          <DialogDescription>The Note, Board decision or letter that approves it.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-5">
          <input type="hidden" name="decisionId" value={row.id} />
          <ProbationAuthorityFields
            values={row}
            fieldErrors={state.status === "error" ? state.fieldErrors : undefined}
            canUseRegistry={canUseRegistry}
            today={today}
          />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save authority"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WithdrawDialog({ row }: { row: ProbationDecisionRecord }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(withdrawProbationDecisionAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Withdraw
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Withdraw this decision?</DialogTitle>
          <DialogDescription>
            {row.outcome === "EXTEND"
              ? "The earlier probation end date comes back."
              : row.outcome === "END"
                ? "The planned last day is removed and the contract carries on."
                : "The probation needs a decision again."}{" "}
            This entry stays in the history.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="decisionId" value={row.id} />
          <label className={LABEL}>
            Reason
            <Textarea name="voidReason" rows={3} minLength={5} maxLength={2000} className="mt-1.5" required />
            {state.status === "error" ? <span className={ERROR}>{state.message}</span> : null}
          </label>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Withdrawing…" : "Withdraw decision"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Probation decisions on the contract page (HR only), newest first. */
export function ProbationDecisionsPanel({
  decisions,
  canUseRegistry,
  today,
}: {
  decisions: ProbationDecisionRecord[];
  canUseRegistry: boolean;
  today: string;
}) {
  if (decisions.length === 0) return null;
  const latestLiveId = decisions.find((row) => !row.withdrawn)?.id ?? null;
  return (
    <section aria-labelledby="probation-decisions" data-testid="probation-decisions">
      <h2 id="probation-decisions" className="text-[0.9375rem] font-semibold text-heading">
        Probation decisions
      </h2>
      <ul className="mt-2 divide-y divide-border">
        {decisions.map((row) => (
          <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
            <div className="min-w-0 space-y-1 text-sm">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <span className={row.withdrawn ? "line-through" : undefined}>{summary(row)}</span>
                {row.withdrawn ? <Badge variant="outline">Withdrawn</Badge> : null}
                {row.closed ? <Badge variant="outline">Contract closed</Badge> : null}
              </p>
              <p className="text-muted-foreground">
                Recorded {formatDisplayDate(row.decidedOn)}
                {row.decidedBy ? ` by ${row.decidedBy}` : ""}
              </p>
              <p className="text-muted-foreground">
                Authority:{" "}
                {row.registryHref && row.authorityLabel ? (
                  <Link href={row.registryHref} className="font-medium text-foreground underline underline-offset-4">
                    {row.authorityLabel}
                  </Link>
                ) : (
                  (row.authorityLabel ?? "not added yet")
                )}
                {row.authorityDate ? ` · ${formatDisplayDate(row.authorityDate)}` : ""}
              </p>
              {row.reason ? <p className="whitespace-pre-wrap">{row.reason}</p> : null}
              {row.withdrawn ? (
                <p className="text-muted-foreground">
                  Withdrawn {formatDisplayDate(row.withdrawn.on)}
                  {row.withdrawn.by ? ` by ${row.withdrawn.by}` : ""}: {row.withdrawn.reason}
                </p>
              ) : null}
            </div>
            {row.withdrawn ? null : (
              <div className="flex gap-2">
                <AuthorityDialog row={row} canUseRegistry={canUseRegistry} today={today} />
                {row.id === latestLiveId && !row.closed ? <WithdrawDialog row={row} /> : null}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
