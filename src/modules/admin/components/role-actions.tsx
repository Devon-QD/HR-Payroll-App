"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useActionState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import {
  deleteRole,
  duplicateRoleAsCustom,
  type DeleteRoleState,
  type DuplicateRoleState,
} from "@/src/modules/admin/actions/save-role";

const idleDelete: DeleteRoleState = {
  status: "idle",
  message: "",
};

const idleDuplicate: DuplicateRoleState = {
  status: "idle",
  message: "",
};

type RoleActionsProps = {
  roleId: string;
  roleName: string;
  isSystem: boolean;
  assignmentCount: number;
};

export function RoleActions({
  roleId,
  roleName,
  isSystem,
  assignmentCount,
}: RoleActionsProps) {
  const router = useRouter();
  const deletionAllowed = useRecordDeletionAllowed();
  const [confirm, confirmDialog] = useConfirm();
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteRole,
    idleDelete,
  );
  const [duplicateState, duplicateAction, duplicatePending] = useActionState(
    duplicateRoleAsCustom,
    idleDuplicate,
  );
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (deleteState.status === "success") {
      toast.success(deleteState.message);

      if (deleteState.redirectTo) {
        router.push(deleteState.redirectTo);
        router.refresh();
      }
    }

    if (deleteState.status === "error") {
      toast.error(deleteState.message);
    }
  }, [deleteState, router]);

  useEffect(() => {
    if (duplicateState.status === "success") {
      toast.success(duplicateState.message);

      if (duplicateState.redirectTo) {
        router.push(duplicateState.redirectTo);
        router.refresh();
      }
    }

    if (duplicateState.status === "error") {
      toast.error(duplicateState.message);
    }
  }, [duplicateState, router]);

  const pending = deletePending || duplicatePending;

  const items: OverflowMenuItem[] = [
    {
      key: "duplicate",
      label: duplicatePending
        ? "Duplicating…"
        : "Duplicate as custom role",
      disabled: pending,
      onSelect: () => {
        const formData = new FormData();
        formData.set("sourceId", roleId);
        startTransition(() => {
          duplicateAction(formData);
        });
      },
    },
  ];

  if (!isSystem && deletionAllowed) {
    items.push({
      key: "delete",
      label: deletePending ? "Deleting…" : "Delete role",
      disabled: pending,
      destructive: true,
      separatorBefore: true,
      onSelect: async () => {
        if (assignmentCount > 0) {
          toast.error(
            `Revoke ${assignmentCount} active assignment${assignmentCount === 1 ? "" : "s"} before deleting.`,
          );
          return;
        }

        const confirmed = await confirm({
          title: `Delete custom role “${roleName}”?`,
          description: "This cannot be undone.",
          confirmLabel: "Delete role",
          tone: "destructive",
        });
        if (!confirmed) {
          return;
        }

        const formData = new FormData();
        formData.set("id", roleId);
        startTransition(() => {
          deleteAction(formData);
        });
      },
    });
  }

  return (
    <>
      <OverflowMenu label="Role actions" items={items} />
      {confirmDialog}
    </>
  );
}
