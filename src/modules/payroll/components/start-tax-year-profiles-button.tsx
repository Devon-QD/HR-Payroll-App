"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/src/components/app/overlays/modal";
import {
  startTaxYearProfiles,
  type StartTaxYearProfilesState,
} from "@/src/modules/payroll/actions/start-tax-year-profiles";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const IDLE: StartTaxYearProfilesState = { status: "idle", message: "" };

/** Confirms, then starts draft tax profiles for everyone missing one. */
export function StartTaxYearProfilesButton({
  taxYear,
  count,
}: {
  taxYear: number;
  count: number;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useKeepValuesFormAction(startTaxYearProfiles, IDLE, { resetOnSuccess: true });

  if (state.status === "success") {
    return (
      <p className="max-w-56 text-right text-xs text-success" role="status">
        {state.message}
      </p>
    );
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="start-tax-year-profiles">
        Start {count} profile{count === 1 ? "" : "s"}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={`Start ${taxYear} tax profiles?`}
        description={`Creates a draft ${taxYear} profile for ${count} ${count === 1 ? "person" : "people"} who don't have one yet.`}
        size="sm"
        footer={
          <form onSubmit={action} className="flex gap-2">
            <input type="hidden" name="taxYear" value={taxYear} />
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Starting…" : "Start profiles"}
            </Button>
          </form>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Each draft starts with no TD1, the same as having no profile.</li>
          <li>TD1 details and allowances start empty, ready for HR to record.</li>
          <li>Existing profiles, for any year, are not changed.</li>
          <li>Until a {taxYear} TD1 is recorded, {taxYear} PAYE is worked out without the personal allowance, so it is higher.</li>
        </ul>
        {state.status === "error" ? (
          <p className="text-sm text-destructive" role="alert">
            {state.message}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
