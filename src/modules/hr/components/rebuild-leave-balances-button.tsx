"use client";

import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  rebuildLeaveBalancesForLeaveType,
  type LeaveEntitlementFormState,
} from "@/src/modules/hr/actions/manage-leave-entitlement-rule";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: LeaveEntitlementFormState = {
  status: "idle",
  message: "",
};

export function RebuildLeaveBalancesButton({
  leaveTypeId,
}: {
  leaveTypeId: string;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    rebuildLeaveBalancesForLeaveType,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction}>
      <input type="hidden" name="leaveTypeId" value={leaveTypeId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <RefreshCw />
        {pending ? "Rebuilding…" : "Rebuild balances"}
      </Button>
    </form>
  );
}
