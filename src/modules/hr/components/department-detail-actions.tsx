"use client";

import Link from "next/link";
import { Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DeleteMenuItem } from "@/src/components/app/collection/delete-menu-item";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import {
  deleteDepartment,
  previewDepartmentDeletion,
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
  // Settings → Security switches: no Delete (and no empty ⋯) while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  return (
    <PageActionsEnd>
      <Button nativeButton={false} render={<Link href={editHref} />}>
        <Pencil />
        Edit department
      </Button>
      {deletionAllowed ? (
      <OverflowMenu
        label="Department actions"
        testId="department-detail-actions"
        items={[]}
      >
        {/* Delete is last in the ⋯ menu. The window checks first and says why
            it cannot go, before anything is deleted (v0.215.0). */}
        <DeleteMenuItem
          separated={false}
          label="Delete department"
          noun="department"
          name={departmentName}
          detail="Nobody has worked in it and nothing else uses it."
          loadPreview={() => previewDepartmentDeletion(departmentId)}
          onConfirm={() => {
            const formData = new FormData();
            formData.set("departmentId", departmentId);
            formData.set("confirmed", "on");
            return deleteDepartment(initialState, formData);
          }}
          successMessage="Department deleted."
        />
      </OverflowMenu>
      ) : null}
    </PageActionsEnd>
  );
}
