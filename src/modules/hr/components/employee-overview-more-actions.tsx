"use client";

import { useState } from "react";

import { PageActionsEnd } from "@/src/components/layout/page-actions";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import {
  AssignLeaveWorkflowProfileDialog,
  AssignLeaveWorkflowProfileMenuItem,
} from "@/src/modules/hr/components/assign-leave-workflow-profile-dialog";
import {
  OffboardingStartDialog,
  OffboardingStartMenuItem,
} from "@/src/modules/hr/components/offboarding-start-dialog";
import type { EmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";

type EmployeeOverviewMoreActionsProps = {
  employeeId: string;
  /** Non-offboarding overflow items (Edit, Manage access, New contract, …). */
  items: OverflowMenuItem[];
  /** Optional custody count forwarded into the dialog host for the modal agent. */
  openCustodyCount?: number;
  /**
   * When set (HR leave/people manage), adds Leave workflow profile assign
   * and mounts the frost dialog.
   */
  leaveWorkflowAssignment?: EmployeeLeaveWorkflowAssignment | null;
  /** False once they are leaving or have left. */
  canStartLeaving: boolean;
};

/**
 * Identity-row ⋮ More for employee Overview — mounts OffboardingStartDialog
 * and adds the "Start leaving process" entry. Optionally Leave
 * workflow profile assign.
 */
export function EmployeeOverviewMoreActions({
  employeeId,
  items,
  openCustodyCount = 0,
  leaveWorkflowAssignment = null,
  canStartLeaving,
}: EmployeeOverviewMoreActionsProps) {
  const [offboardingOpen, setOffboardingOpen] = useState(false);
  const [leaveWorkflowOpen, setLeaveWorkflowOpen] = useState(false);

  const menuItems: OverflowMenuItem[] = [...items];

  if (leaveWorkflowAssignment) {
    menuItems.push(
      AssignLeaveWorkflowProfileMenuItem({
        onSelect: () => setLeaveWorkflowOpen(true),
        separatorBefore: menuItems.length > 0,
      }),
    );
  }

  if (canStartLeaving) menuItems.push(
    OffboardingStartMenuItem({
      onOffboardingClick: () => setOffboardingOpen(true),
      separatorBefore: menuItems.length > 0,
    }),
  );

  if (menuItems.length === 0) {
    return null;
  }

  return (
    <PageActionsEnd>
      <OverflowMenu label="Employee actions" items={menuItems} />
      <OffboardingStartDialog
        employeeId={employeeId}
        open={offboardingOpen}
        onOpenChange={setOffboardingOpen}
        openCustodyCount={openCustodyCount}
      />
      {leaveWorkflowAssignment ? (
        <AssignLeaveWorkflowProfileDialog
          open={leaveWorkflowOpen}
          onOpenChange={setLeaveWorkflowOpen}
          assignment={leaveWorkflowAssignment}
        />
      ) : null}
    </PageActionsEnd>
  );
}
