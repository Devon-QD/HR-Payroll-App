"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  confirmReturnToDuty,
  type ConfirmReturnToDutyState,
} from "@/src/modules/hr/actions/confirm-return-to-duty";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ConfirmReturnToDutyState = {
  status: "idle",
  message: "",
};

export function ConfirmReturnToDutyForm({
  leaveRequestId,
}: {
  leaveRequestId: string;
}) {
  const [state, action, pending] = useKeepValuesFormAction(
    confirmReturnToDuty,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
    if (state.status === "error") toast.error(state.message);
  }, [state]);

  return (
    <form onSubmit={action} className="mt-3">
      <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Confirming…" : "Confirm return to duty"}
      </Button>
    </form>
  );
}
