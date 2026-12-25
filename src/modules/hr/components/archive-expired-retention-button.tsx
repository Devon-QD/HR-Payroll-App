"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  archiveExpiredRetentionNow,
  type ArchiveRetentionActionState,
} from "@/src/modules/hr/actions/archive-correspondence-retention";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ArchiveRetentionActionState = {
  status: "idle",
  message: "",
};

export function ArchiveExpiredRetentionButton() {
  const [state, action, pending] = useKeepValuesFormAction(
    archiveExpiredRetentionNow,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={action}>
      <Button type="submit" variant="outline" disabled={pending}>
        Archive expired now
      </Button>
    </form>
  );
}
