"use client";

import { startTransition, useState } from "react";
import { ListChecks, PauseCircle, PlayCircle, Send, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDeleteRunner } from "@/src/components/app/collection/delete-menu-item";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  checkPublishAction,
  discardDraftAction,
  publishDraftAction,
  setNextNumberAction,
  setSequenceActiveAction,
  type NumberingState,
} from "@/src/modules/numbering/actions/numbering-actions";
import type { PublishCheck } from "@/src/modules/numbering/services/numbering-admin-service";
import { CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";

const IDLE: NumberingState = { status: "idle", message: "" };

/** Validate the draft (collisions with the register, other sequences) then publish. */
export function PublishDraftPanel({ sequenceId, canDiscard }: { sequenceId: string; canDiscard: boolean }) {
  const [check, setCheck] = useState<PublishCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [, publish, publishing] = useToastAction(publishDraftAction, IDLE, (result) => {
    if (result.status === "success") setCheck(null);
  });
  // Asks first, in the one shared window (v0.215.0).
  const [runDelete, deleteDialog, discarding] = useDeleteRunner();

  function runCheck() {
    setChecking(true);
    startTransition(async () => {
      setCheck(await checkPublishAction(sequenceId));
      setChecking(false);
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={runCheck} disabled={checking}>
          <ListChecks />
          {checking ? "Checking…" : "Check before publishing"}
        </Button>
        {canDiscard ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={discarding}
              onClick={() =>
                void runDelete({
                  title: "Delete the draft changes?",
                  detail: "The numbering in use stays as it is. Only the unpublished draft goes.",
                  confirmLabel: "Delete draft",
                  // A draft of a setting, not a record: not affected by the deleting switch.
                  onConfirm: () => {
                    const formData = new FormData();
                    formData.set("sequenceId", sequenceId);
                    return discardDraftAction(IDLE, formData);
                  },
                })
              }
            >
              <Trash2 />
              {discarding ? "Deleting…" : "Delete draft"}
            </Button>
            {deleteDialog}
          </>
        ) : null}
      </div>
      {check ? (
        <div className="space-y-2 rounded-lg border border-border p-3 text-sm" aria-live="polite">
          {check.errors.length > 0 ? (
            check.errors.map((error) => (
              <p key={error} role="alert" className="text-destructive">
                {error}
              </p>
            ))
          ) : (
            <p className="text-success">Ready to publish. No collisions with the register or other sequences.</p>
          )}
          {check.warnings.map((warning) => (
            <p key={warning} className="text-xs text-warning-ink">
              {warning}
            </p>
          ))}
          {check.samples.length > 0 ? (
            <p className="font-mono text-xs text-muted-foreground">Next: {check.samples.join(", ")}</p>
          ) : null}
          {check.errors.length === 0 ? (
            <form action={publish}>
              <input type="hidden" name="sequenceId" value={sequenceId} />
              <Button type="submit" size="sm" disabled={publishing}>
                <Send />
                {publishing ? "Publishing…" : "Publish this format"}
              </Button>
              <span className={HINT}>References already issued keep their numbers and format.</span>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Opening number from a manual register, or a controlled reset. */
export function SetNextNumberForm({
  sequenceId,
  scopes,
  periodLabel,
}: {
  sequenceId: string;
  scopes: { key: string; label: string; next: string }[];
  periodLabel: string;
}) {
  const [round, setRound] = useState(0);
  const [state, action, pending] = useToastAction(setNextNumberAction, IDLE, (result) => {
    if (result.status === "success") setRound((value) => value + 1);
  });
  return (
    <form key={round} onSubmit={submitKeepingValues(action)} className="space-y-3">
      <input type="hidden" name="sequenceId" value={sequenceId} />
      <p className="text-sm text-muted-foreground">
        Use this to continue an existing register (if the last note issued was …/048, set 49) or for a reset your policy
        allows. It applies to the current period ({periodLabel}). Numbers already issued in this period can never be
        reused.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        {scopes.length > 1 ? (
          <label className={LABEL}>
            Counter
            <select name="scopeKey" className={CONTROL}>
              {scopes.map((scope) => (
                <option key={scope.key} value={scope.key}>
                  {scope.label} (next {scope.next})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="scopeKey" value={scopes[0]?.key ?? "ORG"} />
        )}
        <label className={LABEL}>
          Next number
          <Input name="nextValue" type="number" min={1} required className="mt-1.5" placeholder="e.g. 49" />
        </label>
        <label className={`${LABEL} sm:col-span-2`}>
          Reason
          <Input name="reason" required minLength={5} maxLength={300} className="mt-1.5" placeholder="e.g. Continuing the manual Board Note register" />
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" className="mt-1" required />
        I have checked the earlier register: this number has not been used.
      </label>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Setting…" : "Set next number"}
      </Button>
    </form>
  );
}

export function SuspendSequenceForm({ sequenceId, active }: { sequenceId: string; active: boolean }) {
  const [, action, pending] = useToastAction(setSequenceActiveAction, IDLE);
  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="sequenceId" value={sequenceId} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      {active ? (
        <label className={`${LABEL} min-w-64 flex-1`}>
          Reason for suspending
          <Input name="reason" required minLength={5} maxLength={300} className="mt-1.5" placeholder="e.g. Numbering moves to the new financial year format" />
        </label>
      ) : null}
      <Button type="submit" size="sm" variant={active ? "outline" : "secondary"} disabled={pending}>
        {active ? <PauseCircle /> : <PlayCircle />}
        {active ? "Suspend sequence" : "Reactivate sequence"}
      </Button>
    </form>
  );
}
