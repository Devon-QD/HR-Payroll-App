"use client";

import { Badge } from "@/components/ui/badge";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import {
  employeeEntityTabs,
  type EmployeeEntityTabId,
} from "@/src/modules/hr/lib/employee-entity-tabs";
import {
  employeeHeaderBadgeLabel,
  type EmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";

type EmployeeEntityNavProps = {
  employeeId: string;
  current: EmployeeEntityTabId;
  workforceCategory?: string | null;
  isFullEmployee?: boolean;
  assetsEnabled?: boolean;
  payrollEnabled?: boolean;
  leadershipRole?: EmployeeLeadershipRole;
  positionTitle?: string | null;
  /** Sticky strip on long Overview / file bodies. */
  sticky?: boolean;
  className?: string;
};

/**
 * Sibling tabs under the employee page header (Overview, contracts, file, …).
 * Shared WorkspaceEntityTabs chrome with `/me` — More holds JD / appraisals.
 */
export function EmployeeEntityNav({
  employeeId,
  current,
  workforceCategory,
  isFullEmployee,
  assetsEnabled,
  payrollEnabled,
  leadershipRole,
  positionTitle,
  sticky = true,
  className,
}: EmployeeEntityNavProps) {
  const { primary, more } = employeeEntityTabs({
    employeeId,
    current,
    workforceCategory,
    isFullEmployee,
    assetsEnabled,
    payrollEnabled,
  });

  return (
    <WorkspaceEntityTabs
      ariaLabel="Employee sections"
      sticky={sticky}
      className={className}
      tabs={primary}
      moreItems={more}
      trailing={
        leadershipRole ? (
          <Badge variant="outline" className="ml-auto">
            {employeeHeaderBadgeLabel(leadershipRole, positionTitle)}
          </Badge>
        ) : null
      }
    />
  );
}
