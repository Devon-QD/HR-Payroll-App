"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { OverrideReasonField } from "@/src/modules/hr/components/override-reason-field";
import {
  acknowledgeLeaveRequest,
  type LeaveAcknowledgeFormState,
} from "@/src/modules/hr/actions/acknowledge-leave-request";

const initialState: LeaveAcknowledgeFormState = {
  status: "idle",
  message: "",
};

export function LeaveAcknowledgeForm({
  leaveRequestId,
  requiresOverride = false,
}: {
  leaveRequestId: string;
  /** Acknowledging someone else's step: a reason is required and audited. */
  requiresOverride?: boolean;
}) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [state, formAction, pending] = useActionState(
    acknowledgeLeaveRequest,
    initialState,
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
      {state.status === "error" && (
        <p className="text-sm text-destructive">{state.message}</p>
      )}

      <p className="text-xs text-muted-foreground">
        Acknowledgement is not approval — the final approver decides after the
        reporting line has acknowledged.
      </p>

      {requiresOverride ? (
        <OverrideReasonField
          id="ackOverrideReason"
          value={overrideReason}
          onChange={setOverrideReason}
        />
      ) : null}

      <div>
        <label htmlFor="ackComment" className="text-sm font-medium">
          Comment (optional)
        </label>

        <Textarea
          id="ackComment"
          rows={2}
          className="mt-1.5"
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Optional note"
        />
      </div>

      <form action={formAction}>
        <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
        <input type="hidden" name="comment" value={comment} />
        {requiresOverride ? (
          <input type="hidden" name="overrideReason" value={overrideReason} />
        ) : null}
        <Button type="submit" disabled={pending} variant="secondary">
          <Check />
          Acknowledge
        </Button>
      </form>
    </div>
  );
}
