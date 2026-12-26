"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/src/components/app/overlays/confirm-dialog";
import { undoGratuityApproval } from "@/src/modules/payroll/actions/manage-gratuity-settlement";

/** Asks why and says what will happen, then takes back an approval given by mistake. */
export function UndoGratuityApproval({ settlementId, employeeName, onPayRun }: { settlementId: string; employeeName: string; onPayRun: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [refused, setRefused] = useState("");
  const [pending, startTransition] = useTransition();
  const submit = () => {
    const data = new FormData();
    data.set("settlementId", settlementId);
    data.set("reason", reason);
    startTransition(async () => {
      const result = await undoGratuityApproval({ status: "idle", message: "" }, data);
      if (result.status !== "success") {
        // Stays in the window: it says what to do instead.
        setRefused(result.message);
        return;
      }
      toast.success(result.message);
      setOpen(false);
      setReason("");
    });
  };

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => { setRefused(""); setOpen(true); }}>
        Undo approval
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        onConfirm={submit}
        pending={pending}
        confirmLabel={pending ? "Undoing…" : "Undo approval"}
        cancelLabel="Keep it approved"
        title={`Undo the approval of ${employeeName}'s gratuity?`}
        description={`It goes back to before it was approved, so you can work it out again. It must be approved again before it can be paid.${onPayRun ? " If its pay run is still a draft, it comes off that run too." : ""} This approval and your reason stay on record.`}
      >
        <label className="grid gap-1.5 text-sm">
          Why are you undoing it?
          <Input value={reason} maxLength={500} required onChange={(event) => { setReason(event.target.value); setRefused(""); }} />
        </label>
        {refused ? <p role="alert" className="mt-3 text-sm text-destructive">{refused}</p> : null}
      </ConfirmDialog>
    </>
  );
}
