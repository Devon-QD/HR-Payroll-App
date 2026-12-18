import { cache } from "react";

import { prisma } from "@/lib/prisma";
import {
  resolveLeaveAuthorityAlongReportingLine,
  type LeaveAuthorityCandidate,
  type LeaveAuthoritySeat,
} from "@/src/modules/hr/lib/leave-authority-holder";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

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

type HolderRow = {
  isActing: boolean;
  employee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    employmentStatus: string;
    user: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      isActive: boolean;
    } | null;
  };
};

function toCandidate(holder: HolderRow): LeaveAuthorityCandidate {
  const user = holder.employee.user?.isActive ? holder.employee.user : null;
  return {
    isActing: holder.isActing,
    employeeId: holder.employee.id,
    employeeName: `${holder.employee.firstName} ${holder.employee.lastName}`,
    employeeNumber: holder.employee.employeeNumber,
    employmentStatus: holder.employee.employmentStatus,
    userId: user?.id ?? null,
    userEmail: user?.email ?? null,
    userName: user ? `${user.firstName} ${user.lastName}` : null,
  };
}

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
 * Resolve the leave/managerial supervisor for an employee.
 * Prefer assignment reportsTo override, else position reportsTo; acting holders;
 * ACTIVE + linked user only; escalate up reportsTo, skipping GOVERNANCE seats.
 */
export async function resolveEmployeeSupervisor(
  employeeId: string,
): Promise<ResolvedEmployeeSupervisor | null> {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      positionId: true,
      position: {
        select: {
          id: true,
          title: true,
          reportsToPositionId: true,
        },
      },
      assignments: {
        where: { isCurrent: true, positionId: { not: null } },
        orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
        take: 1,
        select: {
          id: true,
          reportsToPositionId: true,
          position: {
            select: {
              id: true,
              title: true,
              reportsToPositionId: true,
            },
          },
        },
      },
    },
  });

  if (!employee) {
    return null;
  }

  const assignment = employee.assignments[0] ?? null;
  const employeePosition = assignment?.position ?? employee.position;

  if (!employeePosition) {
    return emptyResult(employeeId, assignment?.id ?? null, "NO_POSITION");
  }

  const usedAssignmentReportingOverride = Boolean(
    assignment?.reportsToPositionId,
  );
  const immediateReportsToPositionId =
    assignment?.reportsToPositionId ?? employeePosition.reportsToPositionId;

  if (!immediateReportsToPositionId) {
    return emptyResult(employeeId, assignment?.id ?? null, "NO_REPORTING_LINE", {
      employeePositionId: employeePosition.id,
      employeePositionTitle: employeePosition.title,
      usedAssignmentReportingOverride,
    });
  }

  const positions = await prisma.position.findMany({
    where: {
      department: { organizationId: employee.organizationId },
    },
    select: {
      id: true,
      title: true,
      reportsToPositionId: true,
      chartGroup: true,
      assignments: {
        where: { isCurrent: true },
        orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
        select: {
          isActing: true,
          employee: {
            select: {
              id: true,
              employeeNumber: true,
              firstName: true,
              lastName: true,
              employmentStatus: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  isActive: true,
                },
              },
            },
          },
        },
      },
      employees: {
        where: {
          isArchived: false,
          employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] },
          ...staffOnlyEmployeeWhere(),
        },
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          employmentStatus: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  const seatsById = new Map<string, LeaveAuthoritySeat>();

  for (const position of positions) {
    const assignmentHolders: HolderRow[] = position.assignments.map((item) => ({
      isActing: item.isActing,
      employee: item.employee,
    }));
    const employeeHolders: HolderRow[] = position.employees
      .filter(
        (holder) =>
          !assignmentHolders.some(
            (assigned) => assigned.employee.id === holder.id,
          ),
      )
      .map((holder) => ({
        isActing: false,
        employee: holder,
      }));

    seatsById.set(position.id, {
      positionId: position.id,
      positionTitle: position.title,
      reportsToPositionId: position.reportsToPositionId,
      chartGroup: position.chartGroup,
      candidates: [...assignmentHolders, ...employeeHolders].map(toCandidate),
    });
  }

  const resolved = resolveLeaveAuthorityAlongReportingLine({
    startSeatId: immediateReportsToPositionId,
    seatsById,
  });

  if (!resolved.ok) {
    const last = resolved.lastSeat;
    if (resolved.reason === "NO_REPORTING_LINE") {
      return emptyResult(
        employeeId,
        assignment?.id ?? null,
        "NO_REPORTING_LINE",
        {
          employeePositionId: employeePosition.id,
          employeePositionTitle: employeePosition.title,
          usedAssignmentReportingOverride,
        },
      );
    }

    return emptyResult(employeeId, assignment?.id ?? null, "NO_USABLE_AUTHORITY", {
      employeePositionId: employeePosition.id,
      employeePositionTitle: employeePosition.title,
      usedAssignmentReportingOverride,
      supervisorPositionId: last?.positionId ?? "",
      supervisorPositionTitle: last?.positionTitle ?? "",
      hopsEscalated: resolved.hopsEscalated,
      escalatedFromImmediate: resolved.hopsEscalated > 0,
    });
  }

  return {
    employeeId,
    assignmentId: assignment?.id ?? null,
    employeePositionId: employeePosition.id,
    employeePositionTitle: employeePosition.title,
    usedAssignmentReportingOverride,
    supervisorPositionId: resolved.seat.positionId,
    supervisorPositionTitle: resolved.seat.positionTitle,
    supervisorEmployeeId: resolved.holder.employeeId,
    supervisorEmployeeName: resolved.holder.employeeName,
    supervisorEmployeeNumber: resolved.holder.employeeNumber ?? null,
    supervisorUserId: resolved.holder.userId,
    supervisorUserEmail: resolved.holder.userEmail,
    supervisorUserName: resolved.holder.userName,
    isActingSupervisor: resolved.usedActing,
    escalatedFromImmediate: resolved.escalated,
    hopsEscalated: resolved.hopsEscalated,
    resolutionIssue: null,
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
export const getCachedEmployeeSupervisor = cache(resolveEmployeeSupervisor);
