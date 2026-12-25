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
  deleteLeaveRequest,
  type LeaveLifecycleFormState,
} from "@/src/modules/hr/actions/manage-leave-request";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idleState: LeaveLifecycleFormState = {
  status: "idle",
  message: "",
};

type LeaveRequestDeleteActionProps = {
  leaveRequestId: string;
  requestLabel: string;
  /** Extra overflow items shown before Delete (navigation, etc.). */
  leadingItems?: OverflowMenuItem[];
  /** When true, redirect to the leave workspace after a successful delete. */
  redirectOnSuccess?: boolean;
  menuLabel?: string;
  testId?: string;
};

/**
 * Overflow ⋮ entry + frost confirm for admin leave-request delete
 * (`leave.manage`). Restores reserved/taken balance on the server.
 */
export function LeaveRequestDeleteAction({
  leaveRequestId,
  requestLabel,
  leadingItems = [],
  redirectOnSuccess = true,
  menuLabel = "Leave request actions",
  testId,
}: LeaveRequestDeleteActionProps) {
  const deletionAllowed = useRecordDeletionAllowed();
  const router = useRouter();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [state, formAction, pending] = useKeepValuesFormAction(
    deleteLeaveRequest,
    idleState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      setDeleteOpen(false);
      if (redirectOnSuccess) {
        router.push("/people/leave");
        router.refresh();
      } else {
        router.refresh();
      }
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state, router, redirectOnSuccess]);

  const items: OverflowMenuItem[] = [
    ...leadingItems,
    {
      key: "delete",
      label: "Delete request",
      destructive: true,
      separatorBefore: leadingItems.length > 0,
      disabled: pending,
      onSelect: () => setDeleteOpen(true),
    },
  ];

  if (!deletionAllowed) return null;
  return (
    <>
      <OverflowMenu label={menuLabel} testId={testId} items={items} />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent
          className="gap-5 p-6 sm:max-w-md"
          showCloseButton={!pending}
        >
          <DialogHeader>
            <DialogTitle>Delete leave request?</DialogTitle>
            <DialogDescription>
              Permanently delete{" "}
              <span className="font-medium text-foreground">{requestLabel}</span>
              . This removes it from leave lists and restores any leave balance
              that this request still consumes. This cannot be undone.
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
              <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
              <Button type="submit" variant="destructive" disabled={pending}>
                <Trash2 />
                {pending ? "Deleting…" : "Delete request"}
              </Button>
            </form>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
