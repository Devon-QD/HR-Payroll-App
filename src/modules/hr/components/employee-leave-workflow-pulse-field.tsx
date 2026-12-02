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
 * Employment card detail (DetailList item): which leave workflow profile
 * applies, with Assign for HR.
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
    <div className="nx-dl-item" data-span="2">
      <dt>Leave workflow</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <span>{assignment.appliesLabel}</span>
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
      </dd>
      {vacationLine ? <dd className="nx-dl-hint">{vacationLine}</dd> : null}
      {sickLine ? <dd className="nx-dl-hint">{sickLine}</dd> : null}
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
