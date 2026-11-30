"use server";

import { isEmployeeInSessionOrganization } from "@/src/modules/auth/lib/organization-scope";
import { getEmployeeAssignedAssets } from "@/src/modules/assets/data/get-employee-assigned-assets";
import type { EmployeeAssignedAsset } from "@/src/modules/assets/data/get-employee-assigned-assets";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

/**
 * Thin loader for OffboardingStartDialog — people.manage gate, then
 * register/custody assigned-assets query.
 */
export async function loadOffboardingStartAssets(
  employeeId: string,
): Promise<EmployeeAssignedAsset[]> {
  const actor = await requireActor("people.manage");
  if (!actor.ok || !(await isEmployeeInSessionOrganization(employeeId))) {
    return [];
  }

  return getEmployeeAssignedAssets(employeeId);
}
