"use server";

import { getLeaveOverlapHints } from "@/src/modules/hr/data/get-leave-calendar";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { prisma } from "@/lib/prisma";
import { leaveClashMessage } from "@/src/modules/hr/lib/leave-day-clash";
import { findLeaveClash } from "@/src/modules/hr/services/leave-day-clash";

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
    employeeId: input.employeeId,
    startDate: input.startDate,
    endDate: input.endDate,
    organizationId,
    forViewer: true,
  });
}

/**
 * Early answer for the leave form: the person's own leave already on any of
 * these days (the same rule the save checks again under lock). Null = free.
 */
export async function fetchOwnLeaveClash(input: {
  employeeId: string;
  startDate: string;
  endDate: string;
  /** The person is booking their own leave ("You already have…"). */
  self: boolean;
}): Promise<{ message: string } | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) return null;
  if (input.endDate < input.startDate) return null;
  const permissionCheck = await requireActor("leave.request", "leave.manage", "leave.approve", "people.manage");
  if (!permissionCheck.ok) return null;
  const actor = permissionCheck.actor;
  if (!actor.canAny("leave.manage", "leave.approve", "people.manage") && actor.employeeId !== input.employeeId) return null;
  const organizationId = await requireSessionOrganizationId();
  const employee = await prisma.employee.findFirst({ where: { id: input.employeeId, organizationId }, select: { id: true } });
  if (!employee) return null;
  const clash = await findLeaveClash(prisma, {
    employeeId: employee.id,
    startDate: new Date(`${input.startDate}T00:00:00.000Z`),
    endDate: new Date(`${input.endDate}T00:00:00.000Z`),
  });
  return clash ? { message: leaveClashMessage(clash, { self: input.self && actor.employeeId === input.employeeId }) } : null;
}
