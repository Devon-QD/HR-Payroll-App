import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import type { OrgSnapshot } from "@/src/modules/governance/lib/model";
import { supervisorOf } from "@/src/modules/governance/lib/supervisor";

export type ResolvedEmployeeSupervisor = {
  employeeId: string;
  assignmentId: string | null;
  employeePositionId: string;
  employeePositionTitle: string;
  /** True when EmployeeAssignment.reportsToPositionId overrode the position default. */
  usedAssignmentReportingOverride: boolean;
  supervisorPositionId: string;
  supervisorPositionTitle: string;
  supervisorEmployeeId: string | null;
  supervisorEmployeeName: string | null;
  supervisorEmployeeNumber: string | null;
  supervisorUserId: string | null;
  supervisorUserEmail: string | null;
  supervisorUserName: string | null;
  isActingSupervisor: boolean;
  /** True when authority walked past the immediate reports-to seat. */
  escalatedFromImmediate: boolean;
  hopsEscalated: number;
  resolutionIssue:
    | null
    | "NO_POSITION"
    | "NO_REPORTING_LINE"
    | "SUPERVISOR_POSITION_VACANT"
    | "SUPERVISOR_USER_MISSING"
    | "NO_USABLE_AUTHORITY";
};

function emptyResult(
  employeeId: string,
  assignmentId: string | null,
  issue: ResolvedEmployeeSupervisor["resolutionIssue"],
  extras?: Partial<ResolvedEmployeeSupervisor>,
): ResolvedEmployeeSupervisor {
  return {
    employeeId,
    assignmentId,
    employeePositionId: "",
    employeePositionTitle: "",
    usedAssignmentReportingOverride: false,
    supervisorPositionId: "",
    supervisorPositionTitle: "",
    supervisorEmployeeId: null,
    supervisorEmployeeName: null,
    supervisorEmployeeNumber: null,
    supervisorUserId: null,
    supervisorUserEmail: null,
    supervisorUserName: null,
    isActingSupervisor: false,
    escalatedFromImmediate: false,
    hopsEscalated: 0,
    resolutionIssue: issue,
    ...extras,
  };
}

/**
 * This person's supervisor, for everything that asks: access, sign-offs,
 * reminders and notices. The same lookup approvals use (lib/supervisor.ts), so
 * they can never disagree. In a loop, pass one snapshot for all of them.
 */
export async function resolveEmployeeSupervisor(employeeId: string, loaded?: OrgSnapshot): Promise<ResolvedEmployeeSupervisor | null> {
  const row = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { organizationId: true, assignments: { where: { isCurrent: true, positionId: { not: null } }, orderBy: [{ isActing: "desc" }, { startDate: "desc" }], take: 1, select: { id: true } } },
  });
  if (!row) return null;
  const org = loaded ?? (await loadOrgSnapshot(row.organizationId));
  const employee = org.employees.get(employeeId), assignmentId = row.assignments[0]?.id ?? null;
  const own = org.positions.get(employee?.positionId ?? "");
  const found = supervisorOf(org, employeeId, new Date());
  const about = { employeePositionId: own?.id ?? "", employeePositionTitle: own?.title ?? "", usedAssignmentReportingOverride: Boolean(employee?.reportsToPositionId) };
  if ("why" in found) {
    return emptyResult(employeeId, assignmentId, found.why === "NOBODY_USABLE" ? "NO_USABLE_AUTHORITY" : found.why, { ...about, supervisorPositionId: found.positionId ?? "", supervisorPositionTitle: found.positionTitle, hopsEscalated: found.passed, escalatedFromImmediate: found.passed > 0 });
  }
  const boss = org.employees.get(found.employeeId)!, user = org.users.get(found.userId)!;
  return {
    employeeId, assignmentId, ...about,
    supervisorPositionId: found.positionId ?? "", supervisorPositionTitle: found.positionTitle,
    supervisorEmployeeId: boss.id, supervisorEmployeeName: boss.name, supervisorEmployeeNumber: boss.number,
    supervisorUserId: user.id, supervisorUserEmail: user.email, supervisorUserName: user.name,
    isActingSupervisor: found.isActing, escalatedFromImmediate: found.passed > 0, hopsEscalated: found.passed, resolutionIssue: null,
  };
}

export function describeSupervisorResolutionIssue(
  supervisor: ResolvedEmployeeSupervisor | null,
): string {
  if (!supervisor) {
    return "A supervisor could not be resolved for your current assignment.";
  }

  switch (supervisor.resolutionIssue) {
    case "NO_POSITION":
      return "You must be assigned to a position before leave can be submitted.";
    case "NO_REPORTING_LINE":
      return supervisor.usedAssignmentReportingOverride
        ? `Your assignment reporting override for ${supervisor.employeePositionTitle} has no usable reporting line. Set who this employee reports to under Organization.`
        : `Your position (${supervisor.employeePositionTitle}) has no reporting line. Set who it reports to under Organization.`;
    case "SUPERVISOR_POSITION_VACANT":
      return `Your reporting line points to ${supervisor.supervisorPositionTitle}, but that position has no assigned employee.`;
    case "SUPERVISOR_USER_MISSING":
      return `Your supervisor is ${supervisor.supervisorEmployeeName} (${supervisor.supervisorPositionTitle}), but they do not have a linked user account.`;
    case "NO_USABLE_AUTHORITY":
      return `No available leave authorizer was found above ${supervisor.employeePositionTitle}. Set an acting assignment or reporting line under Organization.`;
    default:
      return "A supervisor with a linked user account is required before leave can be submitted.";
  }
}

/**
 * Request-cached for page renders (record frame, profile extras), which ask
 * for the same person's line several times. Actions keep the uncached call.
 */
export const getCachedEmployeeSupervisor = cache((employeeId: string) => resolveEmployeeSupervisor(employeeId));
