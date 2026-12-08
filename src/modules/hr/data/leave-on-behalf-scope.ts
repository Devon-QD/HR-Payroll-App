import { getDirectReportsForSupervisor } from "@/src/modules/hr/data/get-team-documents";
import {
  LEAVE_ON_BEHALF_PERMISSION,
  LEAVE_ON_BEHALF_TEAM_PERMISSION,
  resolveLeaveOnBehalfScope,
  type LeaveOnBehalfScope,
} from "@/src/modules/hr/lib/leave-request-mode";

/**
 * Whose leave this person may enter on their behalf: everyone (HR), their
 * direct reports (a supervisor), or nobody. Checked on the server by the
 * page, the route preview and the submit action.
 */
export async function getLeaveOnBehalfScope(actor: {
  can: (permission: string) => boolean;
  employeeId: string | null;
}): Promise<LeaveOnBehalfScope> {
  const canManageLeave = actor.can(LEAVE_ON_BEHALF_PERMISSION);
  const canApproveLeave = actor.can(LEAVE_ON_BEHALF_TEAM_PERMISSION);

  const directReportEmployeeIds =
    !canManageLeave && canApproveLeave && actor.employeeId
      ? (await getDirectReportsForSupervisor(actor.employeeId)).map(
          (report) => report.employeeId,
        )
      : [];

  return resolveLeaveOnBehalfScope({
    canManageLeave,
    canApproveLeave,
    directReportEmployeeIds,
  });
}
