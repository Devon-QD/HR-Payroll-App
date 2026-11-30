"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { AssignLeaveWorkflowProfileDialog } from "@/src/modules/hr/components/assign-leave-workflow-profile-dialog";
import type { EmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";

type EmployeeLeaveWorkflowPulseFieldProps = {
  assignment: EmployeeLeaveWorkflowAssignment;
  /** When true, show Assign control (HR-only). */
  canAssign: boolean;
};

/**
 * Current employment pulse row: which leave workflow profile applies.
 */
export function EmployeeLeaveWorkflowPulseField({
  assignment,
  canAssign,
}: EmployeeLeaveWorkflowPulseFieldProps) {
  const [open, setOpen] = useState(false);
  const vacationLine = assignment.routingPreview?.categories.find(
    (category) => category.category === "VACATION",
  )?.line;
  const sickLine = assignment.routingPreview?.categories.find(
    (category) => category.category === "SICK",
  )?.line;

  return (
    <div>
      <p className="text-xs text-muted-foreground">Leave workflow</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">{assignment.appliesLabel}</p>
        {canAssign ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => setOpen(true)}
          >
            Assign
          </Button>
        ) : null}
      </div>
      {vacationLine ? (
        <p className="mt-1 text-xs text-muted-foreground">{vacationLine}</p>
      ) : null}
      {sickLine ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{sickLine}</p>
      ) : null}
      {canAssign ? (
        <AssignLeaveWorkflowProfileDialog
          open={open}
          onOpenChange={setOpen}
          assignment={assignment}
        />
      ) : null}
    </div>
  );
}
