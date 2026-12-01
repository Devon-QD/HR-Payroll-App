"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { AssignPositionLeaveWorkflowProfileDialog } from "@/src/modules/hr/components/assign-position-leave-workflow-profile-dialog";
import { LeaveRoutingPreviewPanel } from "@/src/modules/hr/components/leave-routing-preview-panel";
import type { PositionLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";

type PositionLeaveWorkflowPanelProps = {
  assignment: PositionLeaveWorkflowAssignment;
  canManage: boolean;
};

/**
 * Structure → Position: leave workflow default + routing preview.
 */
export function PositionLeaveWorkflowPanel({
  assignment,
  canManage,
}: PositionLeaveWorkflowPanelProps) {
  const [open, setOpen] = useState(false);

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[0.9375rem] font-semibold text-heading">
              Leave workflow
            </p>
            <p className="mt-1 text-sm font-medium">{assignment.appliesLabel}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Role-band default for this seat. Employees without a personal
              override inherit it; otherwise org category pipelines apply.
            </p>
          </div>
          {canManage ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOpen(true)}
            >
              {assignment.assignedProfileId ? "Change default" : "Set default"}
            </Button>
          ) : null}
        </div>
      </div>

      {assignment.routingPreview ? (
        <LeaveRoutingPreviewPanel preview={assignment.routingPreview} />
      ) : null}

      {canManage ? (
        <AssignPositionLeaveWorkflowProfileDialog
          open={open}
          onOpenChange={setOpen}
          assignment={assignment}
        />
      ) : null}
    </section>
  );
}
