"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import {
  deleteLeaveWorkflowProfile,
  type LeaveWorkflowProfileFormState,
} from "@/src/modules/hr/actions/manage-leave-workflow-profile";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idleState: LeaveWorkflowProfileFormState = {
  status: "idle",
  message: "",
};

type LeaveWorkflowProfileRowActionsProps = {
  profileId: string;
  profileName: string;
  employeeCount: number;
  positionDefaultCount: number;
};

/**
 * List-row ⋮ menu for leave workflow profiles — Edit + Delete with frost confirm.
 */
export function LeaveWorkflowProfileRowActions({
  profileId,
  profileName,
  employeeCount,
  positionDefaultCount,
}: LeaveWorkflowProfileRowActionsProps) {
  const router = useRouter();
  const deletionAllowed = useRecordDeletionAllowed();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [state, formAction, pending] = useKeepValuesFormAction(
    deleteLeaveWorkflowProfile,
    idleState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      setDeleteOpen(false);
      router.refresh();
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state, router]);

  const hasReferences = employeeCount > 0 || positionDefaultCount > 0;

  const items: OverflowMenuItem[] = [
    {
      key: "edit",
      label: "Edit",
      href: `/people/leave/workflow/profiles/${profileId}`,
    },
    // Settings → Security switches: no Delete while deleting is off.
    ...(deletionAllowed
      ? [
          {
            key: "delete",
            label: "Delete",
            destructive: true,
            separatorBefore: true,
            disabled: pending,
            onSelect: () => setDeleteOpen(true),
          },
        ]
      : []),
  ];

  return (
    <>
      <OverflowMenu
        label={`Actions for ${profileName}`}
        testId={`leave-workflow-profile-row-${profileId}`}
        items={items}
      />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="gap-5 p-6 sm:max-w-md" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>Delete workflow profile?</DialogTitle>
            <DialogDescription>
              Permanently delete{" "}
              <span className="font-medium text-foreground">{profileName}</span>
              . This cannot be undone.
              {hasReferences ? (
                <>
                  {" "}
                  {employeeCount > 0
                    ? `${employeeCount} employee${employeeCount === 1 ? "" : "s"} will lose this override`
                    : null}
                  {employeeCount > 0 && positionDefaultCount > 0 ? " and " : null}
                  {positionDefaultCount > 0
                    ? `${positionDefaultCount} position${positionDefaultCount === 1 ? "" : "s"} will lose this default`
                    : null}
                  {" — "}
                  they fall back to organization / remaining position defaults.
                  Prefer deactivating the profile if it should stay in history.
                </>
              ) : (
                <> No employees or positions currently reference it.</>
              )}
            </DialogDescription>
          </DialogHeader>

          {state.status === "error" ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
            >
              {state.message}
            </div>
          ) : null}

          <DialogFooter className="-mx-6 -mb-6 mt-1">
            <DialogClose
              render={
                <Button type="button" variant="outline" disabled={pending} />
              }
            >
              Cancel
            </DialogClose>
            <form onSubmit={formAction}>
              <input type="hidden" name="id" value={profileId} />
              <Button type="submit" variant="destructive" disabled={pending}>
                <Trash2 />
                {pending ? "Deleting…" : "Delete profile"}
              </Button>
            </form>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
