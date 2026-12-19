"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  confirmCopy,
  useConfirm,
} from "@/src/components/app/overlays/confirm-dialog";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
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

type DepartmentDetailActionsProps = {
  departmentId: string;
  departmentName: string;
  editHref: string;
};

/**
 * Identity-row actions for department detail — Edit stays primary;
 * Delete lives in the shared ⋮ menu (destructive).
 */
export function DepartmentDetailActions({
  departmentId,
  departmentName,
  editHref,
}: DepartmentDetailActionsProps) {
  const deleteFormRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(
    deleteDepartment,
    initialState,
  );
  const [confirm, confirmDialog] = useConfirm();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message, { duration: 15000 });
    }
  }, [state]);

  const items: OverflowMenuItem[] = [
    {
      key: "delete",
      label: pending ? "Deleting…" : checking ? "Checking…" : "Delete department",
      destructive: true,
      disabled: pending || checking,
      onSelect: async () => {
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
        deleteFormRef.current?.requestSubmit();
      },
    },
  ];

  return (
    <PageActionsEnd>
      <form ref={deleteFormRef} action={action} className="hidden">
        <input type="hidden" name="departmentId" value={departmentId} />
        <input type="hidden" name="confirmed" value="on" />
      </form>
      <Button nativeButton={false} render={<Link href={editHref} />}>
        <Pencil />
        Edit department
      </Button>
      <OverflowMenu
        label="Department actions"
        testId="department-detail-actions"
        items={items}
      />
      {confirmDialog}
    </PageActionsEnd>
  );
}
