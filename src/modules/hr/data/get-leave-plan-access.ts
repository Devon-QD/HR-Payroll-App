import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";

export type LeavePlanAccess = { own: boolean; others: boolean };

/** Whether Who's Out offers Plan my leave, for the viewer and for others. */
export async function getLeavePlanAccess(capabilities: UserCapabilities): Promise<LeavePlanAccess> {
  const scope = await getLeaveOnBehalfScope(capabilities);
  return {
    own: capabilities.can("leave.request") && Boolean(capabilities.employeeId),
    others: scope.kind !== "none",
  };
}
