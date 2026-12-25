"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileCheck2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  recordLeavePhysicalDocument,
  type RecordLeavePhysicalDocumentState,
} from "@/src/modules/hr/actions/record-leave-physical-document";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: RecordLeavePhysicalDocumentState = {
  status: "idle",
  message: "",
};

export function LeavePhysicalDocumentForm({
  leaveRequestId,
}: {
  leaveRequestId: string;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [state, formAction, pending] = useKeepValuesFormAction(
    recordLeavePhysicalDocument,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  return (
    <div className="space-y-3">
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Record that a physical (paper/original) supporting document was
        presented for this leave period. Use when the employee could not upload
        a digital file.
      </p>

      <div>
        <label htmlFor="physicalDocNote" className="text-sm font-medium">
          Note (optional)
        </label>
        <Textarea
          id="physicalDocNote"
          rows={2}
          className="mt-1.5"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. Medical certificate received at front desk"
        />
      </div>

      <form onSubmit={formAction}>
        <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
        <input type="hidden" name="physicalDocumentNote" value={note} />
        <Button type="submit" disabled={pending} variant="secondary">
          <FileCheck2 />
          Mark physical document received
        </Button>
      </form>
    </div>
  );
}
