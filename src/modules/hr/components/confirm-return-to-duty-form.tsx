"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  confirmReturnToDuty,
  type ConfirmReturnToDutyState,
} from "@/src/modules/hr/actions/confirm-return-to-duty";

const initialState: ConfirmReturnToDutyState = {
  status: "idle",
  message: "",
};

export function ConfirmReturnToDutyForm({
  leaveRequestId,
}: {
  leaveRequestId: string;
}) {
  const [state, action, pending] = useActionState(
    confirmReturnToDuty,
    initialState,
  );

  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
    if (state.status === "error") toast.error(state.message);
  }, [state]);

  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Confirming…" : "Confirm return to duty"}
      </Button>
    </form>
  );
}
