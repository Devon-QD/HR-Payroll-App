"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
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
  type DeleteDepartmentState,
} from "@/src/modules/hr/actions/delete-department";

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

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  const items: OverflowMenuItem[] = [
    {
      key: "delete",
      label: pending ? "Deleting…" : "Delete department",
      destructive: true,
      disabled: pending,
      onSelect: async () => {
        const confirmed = await confirm({
          ...confirmCopy(
            `Permanently delete department “${departmentName}”?\n\nEmployees currently in this department will be left unassigned (contracts are kept). Positions under the department will be removed. Prefer deactivating departments that should stay in history. This cannot be undone.`,
          ),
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
