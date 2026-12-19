"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  confirmCopy,
  useConfirm,
} from "@/src/components/app/overlays/confirm-dialog";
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
  const deletionAllowed = useRecordDeletionAllowed();
  const router = useRouter();
  const [state, action, pending] = useActionState(deletePosition, initialState);
  const [previewPending, setPreviewPending] = useState(false);
  const [, startSubmit] = useTransition();
  const [confirm, confirmDialog] = useConfirm();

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

  if (!deletionAllowed) return null;
  return (
    <form
      action={action}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;

        setPreviewPending(true);
        let preview: Awaited<ReturnType<typeof previewPositionDeletion>>;
        try {
          preview = await previewPositionDeletion(positionId);
        } finally {
          setPreviewPending(false);
        }

        if (!preview.ok) {
          toast.error(preview.message);
          return;
        }

        const confirmed = await confirm({
          ...confirmCopy(preview.confirmMessage),
          confirmLabel: "Delete position",
          tone: "destructive",
        });
        if (!confirmed) {
          return;
        }

        const formData = new FormData(form);
        formData.set("confirmed", "on");
        if (preview.cascade.some((item) => item.key === "jobDescriptions")) {
          formData.set("cascadeConfirmed", "on");
        }

        startSubmit(() => action(formData));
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
      {confirmDialog}
    </form>
  );
}
