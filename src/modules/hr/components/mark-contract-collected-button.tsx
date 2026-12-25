"use client";

import { useEffect } from "react";
import { PackageCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  markEmploymentContractCollected,
  type MarkContractCollectedState,
} from "@/src/modules/hr/actions/mark-employment-contract-collected";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: MarkContractCollectedState = {
  status: "idle",
  message: "",
};

export function MarkContractCollectedButton({
  employeeId,
  contractId,
}: {
  employeeId: string;
  contractId: string;
}) {
  const [state, action, pending] = useKeepValuesFormAction(
    markEmploymentContractCollected,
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
    <form onSubmit={action}>
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="contractId" value={contractId} />
      <Button type="submit" variant="outline" disabled={pending}>
        <PackageCheck />
        {pending ? "Saving…" : "Mark as collected"}
      </Button>
    </form>
  );
}
