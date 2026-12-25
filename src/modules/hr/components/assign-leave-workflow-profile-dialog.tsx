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
import type { OverflowMenuItem } from "@/src/components/overflow-menu";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  assignEmployeeLeaveWorkflowProfile,
  type LeaveWorkflowProfileFormState,
} from "@/src/modules/hr/actions/manage-leave-workflow-profile";
import type { EmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idleState: LeaveWorkflowProfileFormState = {
  status: "idle",
  message: "",
};

export type AssignLeaveWorkflowProfileDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignment: EmployeeLeaveWorkflowAssignment;
};

/**
 * Frost dialog: assign / clear an employee leave workflow profile override.
 */
export function AssignLeaveWorkflowProfileDialog({
  open,
  onOpenChange,
  assignment,
}: AssignLeaveWorkflowProfileDialogProps) {
  const formId = useId();
  const router = useRouter();
  const [profileId, setProfileId] = useState(
    assignment.assignedProfileId ?? "",
  );
  const [state, formAction, pending] = useKeepValuesFormAction(
    assignEmployeeLeaveWorkflowProfile,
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

  const fallbackHint = assignment.positionDefaultProfileName
    ? `Without an override, this employee uses “${assignment.positionDefaultProfileName}” from their position. Prefer setting defaults on the position instead of per person.`
    : "Without an override, this employee uses the organization category pipelines. Prefer position defaults for role-band exceptions.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 p-6 sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>Leave workflow profile</DialogTitle>
          <DialogDescription>
            Optional override for this employee. Currently applies:{" "}
            <span className="font-medium text-foreground">
              {assignment.appliesLabel}
            </span>
            .
          </DialogDescription>
        </DialogHeader>

        <form id={formId} onSubmit={formAction} className="space-y-4">
          <input type="hidden" name="employeeId" value={assignment.employeeId} />

          <div>
            <FieldLabel htmlFor={`${formId}-profile`}>Profile</FieldLabel>
            <select
              id={`${formId}-profile`}
              name="leaveWorkflowProfileId"
              value={profileId}
              onChange={(event) => setProfileId(event.target.value)}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="">Org / position default</option>
              {assignment.profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
            <FieldHint>{fallbackHint}</FieldHint>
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

export function AssignLeaveWorkflowProfileMenuItem(input: {
  onSelect: () => void;
  separatorBefore?: boolean;
}): OverflowMenuItem {
  return {
    key: "leave-workflow-profile",
    label: "Leave workflow profile",
    onSelect: input.onSelect,
    separatorBefore: input.separatorBefore,
  };
}
