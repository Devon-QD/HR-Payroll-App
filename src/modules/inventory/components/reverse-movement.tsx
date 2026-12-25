"use client";

import { useState } from "react";
import { Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { reverseMovement } from "@/src/modules/inventory/actions/post-movements";
import { FieldError } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import { afterChecks } from "@/src/lib/use-keep-values-form-action";

/** Reverse a movement recorded by mistake: posts its mirror, linked to it. */
export function ReverseMovementForm({ transactionId, number }: { transactionId: string; number: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useInventoryAction(reverseMovement);
  const confirmSubmit = useConfirmSubmit();
  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Undo2 data-icon="inline-start" />
        Reverse
      </Button>
    );
  }
  return (
    <form
      onSubmit={afterChecks(confirmSubmit.handler({
        title: `Reverse ${number}?`,
        description: "A reversal puts the stock back as it was before. Both stay in the history.",
        confirmLabel: "Reverse",
        tone: "destructive",
      }), formAction)}
      className="space-y-2"
      data-testid="reverse-movement"
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="transactionId" value={transactionId} />
      <label htmlFor="reverse-reason" className="block text-[0.8125rem] font-medium">
        Why it is being reversed
      </label>
      <Input id="reverse-reason" name="reason" required autoFocus placeholder="e.g. Entered twice by mistake" />
      <FieldError state={state} name="reason" />
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? "Reversing…" : "Reverse"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
