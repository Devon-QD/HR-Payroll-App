"use server";

import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { searchEmployeesForLeaveBalances } from "@/src/modules/hr/data/get-contract-leave-balances";
import {
  getNewLeaveRequestData,
  getSelfNewLeaveRequestData,
  type NewLeaveRequestData,
} from "@/src/modules/hr/data/get-new-leave-request-data";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import { isLeaveOnBehalfTargetAllowed } from "@/src/modules/hr/lib/leave-request-mode";

export type LeavePlanLoad =
  | { ok: true; data: NewLeaveRequestData }
  | { ok: false; message: string };

export type LeavePlanPerson = { id: string; name: string; employeeNumber: string; departmentName: string | null };

/** Planning is about the days left, so leave without a balance has no place here. */
function withBalancesOnly(data: NewLeaveRequestData): NewLeaveRequestData {
  return { ...data, balances: data.balances.filter((balance) => balance.requiresBalance), eventVersions: {}, eventHistory: null };
}

/**
 * What Plan my leave needs for one person: the same data the leave form
 * loads, behind the same checks. No id: the viewer's own leave. Another id:
 * only someone the viewer may enter leave for (HR anyone, a supervisor their
 * direct reports), exactly as /people/leave/new decides.
 */
export async function loadLeavePlan(employeeId?: string | null): Promise<LeavePlanLoad> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return { ok: false, message: "Sign in again to continue." };

  if (!employeeId || employeeId === capabilities.employeeId) {
    if (!capabilities.can("leave.request") || !capabilities.employeeId) {
      return { ok: false, message: "Your account can't request leave for yourself." };
    }
    const data = await getSelfNewLeaveRequestData();
    return data ? { ok: true, data: withBalancesOnly(data) } : { ok: false, message: "No current contract with leave was found for you." };
  }

  const scope = await getLeaveOnBehalfScope(capabilities);
  if (!isLeaveOnBehalfTargetAllowed(scope, employeeId)) {
    return { ok: false, message: "You can plan leave only for people you may request leave for." };
  }
  const user = await requireCurrentUser();
  const data = await getNewLeaveRequestData({
    employeeId,
    actingUserId: user.id,
    organizationId: user.organizationId,
    mode: "onBehalf",
  });
  return data ? { ok: true, data: withBalancesOnly(data) } : { ok: false, message: "No current contract with leave was found for this person." };
}

/** People the viewer may plan leave for, besides themselves. */
export async function searchLeavePlanPeople(query: string): Promise<LeavePlanPerson[]> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return [];
  const scope = await getLeaveOnBehalfScope(capabilities);
  if (scope.kind === "none") return [];
  const matches = await searchEmployeesForLeaveBalances(query.slice(0, 80), { listAllWhenEmpty: true });
  return matches
    .filter((person) => person.id !== capabilities.employeeId && isLeaveOnBehalfTargetAllowed(scope, person.id))
    .slice(0, 25)
    .map((person) => ({
      id: person.id,
      name: person.name,
      employeeNumber: person.employeeNumber,
      departmentName: person.departmentName,
    }));
}
