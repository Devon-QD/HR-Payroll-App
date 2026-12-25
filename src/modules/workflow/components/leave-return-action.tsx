"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import {
  returnLeaveRequest,
  type ReturnLeaveFormState,
} from "@/src/modules/hr/actions/return-leave-request";
import { OverrideReasonField } from "@/src/modules/hr/components/override-reason-field";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ReturnLeaveFormState = { status: "idle", message: "" };

/**
 * "Return for correction": the current-step approver sends the request back
 * to the employee with a comment. Reserved days are released; the employee
 * corrects and resubmits it as a linked request.
 */
export function LeaveReturnAction({
  leaveRequestId,
  requiresOverride = false,
}: {
  leaveRequestId: string;
  requiresOverride?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [state, formAction, pending] = useKeepValuesFormAction(returnLeaveRequest, initialState, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  const formId = `return-leave-${leaveRequestId}`;

  return (
    <Drawer
      open={open && state.status !== "success"}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="outline">
          <Undo2 />
          Return for correction
        </Button>
      }
      title="Return for correction"
      description="The employee sees your comment, corrects the request and submits it again. Their reserved days are released now."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending || comment.trim().length < 5}>
            <Undo2 />
            {pending ? "Returning…" : "Return to employee"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={formAction} className="space-y-4">
        <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
        {state.status === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        ) : null}
        {requiresOverride ? (
          <>
            <OverrideReasonField id="returnOverrideReason" value={overrideReason} onChange={setOverrideReason} />
            <input type="hidden" name="overrideReason" value={overrideReason} />
          </>
        ) : null}
        <div>
          <label htmlFor="returnComment" className="text-sm font-medium">
            What needs correcting
          </label>
          <Textarea
            id="returnComment"
            name="comment"
            rows={4}
            className="mt-1.5"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="e.g. Please attach the medical certificate and check the end date."
            required
          />
        </div>
      </form>
    </Drawer>
  );
}
