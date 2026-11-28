"use server";

import { getLeaveOverlapHints } from "@/src/modules/hr/data/get-leave-calendar";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export async function fetchLeaveOverlapHints(input: {
  employeeId: string;
  startDate: string;
  endDate: string;
}) {
  const permissionCheck = await requireActor(
    "leave.request",
    "leave.manage",
    "leave.approve",
    "people.manage",
  );

  if (!permissionCheck.ok) {
    return [];
  }

  const actor = permissionCheck.actor;
  const canQueryOthers = actor.canAny(
    "leave.manage",
    "leave.approve",
    "people.manage",
  );

  if (!canQueryOthers && actor.employeeId !== input.employeeId) {
    return [];
  }

  const organizationId = await requireSessionOrganizationId();

  return getLeaveOverlapHints({
    ...input,
    organizationId,
  });
}
