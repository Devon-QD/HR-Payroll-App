"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Ban, MessageSquarePlus } from "lucide-react";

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
import {
  addNoteAction,
  archiveRecordAction,
  cancelReferenceAction,
  type RegistryActionState,
} from "@/src/modules/registry/actions/registry-actions";
import { AREA, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const IDLE: RegistryActionState = { status: "idle", message: "" };

/** Cancel or void an issued reference, with a required reason. */
export function CancelReferenceDialog({ recordId, reference }: { recordId: string; reference: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useToastAction(cancelReferenceAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Ban />
        Cancel or void
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel or void {reference}?</DialogTitle>
          <DialogDescription>
            The reference stays in the register with its subject and description, and the number is never issued again.
            Use <b>Cancelled</b> when the matter was withdrawn, <b>Voided</b> when the number was issued in error.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(action)} className="space-y-4">
          <input type="hidden" name="recordId" value={recordId} />
          <fieldset className="flex gap-4 text-sm">
            <legend className="sr-only">Outcome</legend>
            <label className="inline-flex items-center gap-2">
              <input type="radio" name="kind" value="CANCELLED" defaultChecked /> Cancelled
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="radio" name="kind" value="VOIDED" /> Voided
            </label>
          </fieldset>
          <label className={LABEL}>
            Reason
            <Textarea name="reason" className={AREA} rows={3} required minLength={5} maxLength={1000} placeholder="e.g. Withdrawn before submission" />
          </label>
          {state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Go back</DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Saving…" : "Cancel or void"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ArchiveButton({ recordId, archived }: { recordId: string; archived: boolean }) {
  const [, action, pending] = useToastAction(archiveRecordAction, IDLE);
  return (
    <form onSubmit={submitKeepingValues(action)}>
      <input type="hidden" name="recordId" value={recordId} />
      <input type="hidden" name="archived" value={archived ? "false" : "true"} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {archived ? <ArchiveRestore /> : <Archive />}
        {archived ? "Restore" : "Archive"}
      </Button>
    </form>
  );
}

/** Follow-up update ("Submitted to the Secretary") without touching the description. */
export function AddUpdateForm({ recordId }: { recordId: string }) {
  const [round, setRound] = useState(0);
  const [state, action, pending] = useToastAction(addNoteAction, IDLE, (result) => {
    if (result.status === "success") setRound((value) => value + 1);
  });
  return (
    <form key={round} onSubmit={submitKeepingValues(action)} className="space-y-2">
      <input type="hidden" name="recordId" value={recordId} />
      <label className={LABEL}>
        Add an update
        <Textarea
          name="message"
          className={AREA}
          rows={2}
          maxLength={4000}
          required
          placeholder="e.g. Note prepared · Submitted to the Secretary · Additional information requested"
        />
        <span className={HINT}>Updates are added to the history and can&apos;t be changed later, so the file stays true. To correct one, add another update.</span>
      </label>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        <MessageSquarePlus />
        {pending ? "Adding…" : "Add update"}
      </Button>
    </form>
  );
}
