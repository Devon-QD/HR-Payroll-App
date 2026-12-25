"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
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
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  assignPositionLeaveWorkflowProfile,
  type LeaveWorkflowProfileFormState,
} from "@/src/modules/hr/actions/manage-leave-workflow-profile";
import type { PositionLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idleState: LeaveWorkflowProfileFormState = {
  status: "idle",
  message: "",
};

type AssignPositionLeaveWorkflowProfileDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignment: PositionLeaveWorkflowAssignment;
};

/**
 * Assign / clear a position default leave workflow profile (role-band exception).
 */
export function AssignPositionLeaveWorkflowProfileDialog({
  open,
  onOpenChange,
  assignment,
}: AssignPositionLeaveWorkflowProfileDialogProps) {
  const formId = useId();
  const router = useRouter();
  const [profileId, setProfileId] = useState(
    assignment.assignedProfileId ?? "",
  );
  const [state, formAction, pending] = useKeepValuesFormAction(
    assignPositionLeaveWorkflowProfile,
    idleState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (open) {
      setProfileId(assignment.assignedProfileId ?? "");
    }
  }, [open, assignment.assignedProfileId]);

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      onOpenChange(false);
      router.refresh();
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state, onOpenChange, router]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 p-6 sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>Position leave workflow</DialogTitle>
          <DialogDescription>
            Default for everyone in “{assignment.positionTitle}” who has no
            employee override. Prefer this over per-person profiles.
          </DialogDescription>
        </DialogHeader>

        <form id={formId} onSubmit={formAction} className="space-y-4">
          <input type="hidden" name="positionId" value={assignment.positionId} />

          <div>
            <FieldLabel htmlFor={`${formId}-profile`}>Profile</FieldLabel>
            <select
              id={`${formId}-profile`}
              name="leaveWorkflowProfileId"
              value={profileId}
              onChange={(event) => setProfileId(event.target.value)}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="">Org default</option>
              {assignment.profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
            <FieldHint>
              Currently applies: {assignment.appliesLabel}. Clear to use
              organization category pipelines.
            </FieldHint>
            {assignment.profiles.length === 0 ? (
              <FieldHint>
                No named profiles yet. Create one under Settings → Leave approval options
                → Profiles.
              </FieldHint>
            ) : null}
          </div>
        </form>

        <DialogFooter className="-mx-6 -mb-6 mt-1">
          <DialogClose render={<Button type="button" variant="outline" />}>
            Cancel
          </DialogClose>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
