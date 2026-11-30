"use client";

import { useActionState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  deletePosition,
  previewPositionDeletion,
  type DeletePositionState,
} from "@/src/modules/hr/actions/delete-position";

const initialState: DeletePositionState = {
  status: "idle",
  message: "",
};

export function DeletePositionButton({
  positionId,
  positionTitle,
  size = "default",
  onDeleted,
}: {
  positionId: string;
  positionTitle: string;
  size?: "default" | "sm";
  onDeleted?: () => void;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(deletePosition, initialState);
  const [previewPending, startPreview] = useTransition();

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
      onDeleted?.();
      router.refresh();
    }
  }, [state, router, onDeleted]);

  const busy = pending || previewPending;

  return (
    <form
      action={action}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;

        startPreview(async () => {
          const preview = await previewPositionDeletion(positionId);

          if (!preview.ok) {
            toast.error(preview.message);
            return;
          }

          const confirmed = window.confirm(preview.confirmMessage);
          if (!confirmed) {
            return;
          }

          const formData = new FormData(form);
          formData.set("confirmed", "on");
          if (preview.cascade.some((item) => item.key === "jobDescriptions")) {
            formData.set("cascadeConfirmed", "on");
          }

          action(formData);
        });
      }}
    >
      <input type="hidden" name="positionId" value={positionId} />
      <input type="hidden" name="confirmed" value="on" />
      <Button type="submit" variant="destructive" size={size} disabled={busy}>
        <Trash2 />
        {busy ? "Deleting…" : "Delete"}
      </Button>
      {/* positionTitle kept for callers / a11y; confirm copy comes from preview */}
      <span className="sr-only">Delete {positionTitle}</span>
    </form>
  );
}
