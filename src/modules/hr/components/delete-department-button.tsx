"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  confirmCopy,
  useConfirm,
} from "@/src/components/app/overlays/confirm-dialog";
import {
  deleteDepartment,
  previewDepartmentDeletion,
  type DeleteDepartmentState,
} from "@/src/modules/hr/actions/delete-department";
import { departmentDeleteConfirmMessage } from "@/src/modules/hr/lib/department-delete-copy";

const initialState: DeleteDepartmentState = {
  status: "idle",
  message: "",
};

export function DeleteDepartmentButton({
  departmentId,
  departmentName,
  size = "default",
}: {
  departmentId: string;
  departmentName: string;
  size?: "default" | "sm";
}) {
  const [state, action, pending] = useActionState(
    deleteDepartment,
    initialState,
  );
  const [checking, setChecking] = useState(false);
  const [, startSubmit] = useTransition();
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message, { duration: 15000 });
    }
  }, [state]);

  const busy = pending || checking;

  return (
    <form
      action={action}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;

        // Check first, so the reasons show before anything is deleted.
        setChecking(true);
        let preview: Awaited<ReturnType<typeof previewDepartmentDeletion>>;
        try {
          preview = await previewDepartmentDeletion(departmentId);
        } catch {
          preview = { ok: false, message: "Could not check this department. Try again." };
        } finally {
          setChecking(false);
        }

        if (!preview.ok) {
          toast.error(preview.message, { duration: 15000 });
          return;
        }

        const confirmed = await confirm({
          ...confirmCopy(departmentDeleteConfirmMessage(preview.name || departmentName, preview.removes)),
          confirmLabel: "Delete department",
          tone: "destructive",
        });
        if (!confirmed) {
          return;
        }

        const formData = new FormData(form);
        formData.set("confirmed", "on");
        startSubmit(() => action(formData));
      }}
    >
      <input type="hidden" name="departmentId" value={departmentId} />
      <input type="hidden" name="confirmed" value="on" />
      <Button type="submit" variant="destructive" size={size} disabled={busy}>
        <Trash2 />
        {pending ? "Deleting…" : checking ? "Checking…" : "Delete"}
      </Button>
      {confirmDialog}
    </form>
  );
}
