"use client";

import { useEffect, useState } from "react";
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
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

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
  const [state, formAction, pending] = useKeepValuesFormAction(
    acknowledgeLeaveRequest,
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

      <form onSubmit={formAction}>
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
