/**
 * Resolve category-pipeline step assignees from the **subject employee’s**
 * reporting line (not the submitter’s).
 */

import { prisma } from "@/lib/prisma";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import {
  resolveEmployeeSupervisor,
  describeSupervisorResolutionIssue,
  type ResolvedEmployeeSupervisor,
} from "@/src/modules/hr/data/resolve-employee-supervisor";
import { resolveFinalApproverByPosition } from "@/src/modules/hr/data/resolve-leave-reporting-line";
import type {
  LeaveCategoryPipelineStep,
  LeavePipelineAssigneeKind,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";
import {
  walkReportingLineAncestors,
  type ReportingLineHolder,
  type ReportingLinePosition,
} from "@/src/modules/hr/lib/leave-reporting-line";

export type ResolvedPipelineAssignee = {
  sequenceNumber: number;
  assigneeKind: LeavePipelineAssigneeKind;
  label: string | null;
  capabilityCode: string | null;
  positionId: string | null;
  positionTitle: string | null;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  employeeId: string | null;
  employeeName: string | null;
  /** CAPABILITY steps are a pool (null userId); leave.manage may still act. */
  isCapabilityPool: boolean;
};

export type ResolveLeaveCategoryPipelineAssigneesResult =
  | {
      ok: true;
      assignees: ResolvedPipelineAssignee[];
      supervisor: ResolvedEmployeeSupervisor | null;
    }
  | {
      ok: false;
      message: string;
      assignees: ResolvedPipelineAssignee[];
      supervisor: ResolvedEmployeeSupervisor | null;
    };

type PositionHolderRow = {
  isActing: boolean;
  startDate: Date;
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    user: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      isActive: boolean;
    } | null;
  };
};

function pickHolder(
  assignmentHolders: PositionHolderRow[],
  employeeHolders: Array<{
    id: string;
    firstName: string;
    lastName: string;
    user: PositionHolderRow["employee"]["user"];
  }>,
): ReportingLineHolder | null {
  const combined: Array<{
    isActing: boolean;
    employee: PositionHolderRow["employee"];
  }> = [
    ...assignmentHolders.map((item) => ({
      isActing: item.isActing,
      employee: item.employee,
    })),
    ...employeeHolders
      .filter(
        (holder) =>
          !assignmentHolders.some(
            (assigned) => assigned.employee.id === holder.id,
          ),
      )
      .map((holder) => ({
        isActing: false,
        employee: holder,
      })),
  ];

  if (combined.length === 0) {
    return null;
  }

  const withActiveUser = combined.find(
    (holder) => holder.employee.user?.isActive,
  );
  const chosen = withActiveUser ?? combined[0]!;
  const user = chosen.employee.user?.isActive ? chosen.employee.user : null;

  return {
    positionId: "",
    employeeId: chosen.employee.id,
    employeeName: `${chosen.employee.firstName} ${chosen.employee.lastName}`,
    userId: user?.id ?? null,
    userEmail: user?.email ?? null,
    userName: user ? `${user.firstName} ${user.lastName}` : null,
  };
}

async function resolveReportingLineManager(input: {
  employeeId: string;
  organizationId: string;
  excludeEmployeeId: string;
}): Promise<
  | { ok: true; assignee: Omit<ResolvedPipelineAssignee, "sequenceNumber" | "assigneeKind" | "label" | "capabilityCode" | "isCapabilityPool"> }
  | { ok: false; message: string }
> {
  const [employee, positions] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: input.employeeId },
      select: {
        id: true,
        positionId: true,
        position: { select: { id: true, title: true } },
        assignments: {
          where: { isCurrent: true, positionId: { not: null } },
          orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
          take: 1,
          select: { position: { select: { id: true, title: true } } },
        },
      },
    }),
    prisma.position.findMany({
      where: { department: { organizationId: input.organizationId } },
      select: {
        id: true,
        title: true,
        reportsToPositionId: true,
        assignments: {
          where: { isCurrent: true },
          orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
          select: {
            isActing: true,
            startDate: true,
            employee: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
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
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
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
    }),
  ]);

  const startPosition =
    employee?.assignments[0]?.position ?? employee?.position ?? null;

  if (!employee || !startPosition) {
    return {
      ok: false,
      message:
        "This employee must be assigned to a position before leave can be submitted.",
    };
  }

  const positionsById = new Map<string, ReportingLinePosition>();
  const holdersByPositionId = new Map<string, ReportingLineHolder>();

  for (const position of positions) {
    positionsById.set(position.id, {
      id: position.id,
      title: position.title,
      reportsToPositionId: position.reportsToPositionId,
    });

    const holder = pickHolder(position.assignments, position.employees);
    if (holder) {
      holdersByPositionId.set(position.id, {
        ...holder,
        positionId: position.id,
      });
    }
  }

  // Hop 1 = immediate supervisor; hop 2 = reporting-line manager.
  const ancestors = walkReportingLineAncestors({
    startPositionId: startPosition.id,
    positionsById,
  });

  const managerPosition = ancestors[1] ?? null;
  if (!managerPosition) {
    return {
      ok: false,
      message:
        "No reporting-line manager could be resolved above the immediate supervisor. Check position reporting lines under Employees → Organization.",
    };
  }

  const holder = holdersByPositionId.get(managerPosition.id) ?? null;
  if (!holder) {
    return {
      ok: false,
      message: `Reporting-line manager position (${managerPosition.title}) has no assigned employee.`,
    };
  }

  if (holder.employeeId === input.excludeEmployeeId) {
    return {
      ok: false,
      message:
        "Reporting-line manager resolves to the leave subject; adjust the reporting line.",
    };
  }

  if (!holder.userId) {
    return {
      ok: false,
      message: `Reporting-line manager ${holder.employeeName} (${managerPosition.title}) does not have a linked user account.`,
    };
  }

  return {
    ok: true,
    assignee: {
      positionId: managerPosition.id,
      positionTitle: managerPosition.title,
      userId: holder.userId,
      userEmail: holder.userEmail,
      userName: holder.userName,
      employeeId: holder.employeeId,
      employeeName: holder.employeeName,
    },
  };
}

function supervisorAssigneeMessage(
  supervisor: ResolvedEmployeeSupervisor | null,
  subjectLabel: string,
): string {
  const raw = describeSupervisorResolutionIssue(supervisor);
  // Rephrase second-person supervisor errors for subject employee context.
  return raw
    .replace(/^You must be assigned/, `${subjectLabel} must be assigned`)
    .replace(/^Your position/, `${subjectLabel}'s position`)
    .replace(/^Your reporting line/, `${subjectLabel}'s reporting line`)
    .replace(/^Your supervisor/, `${subjectLabel}'s supervisor`)
    .replace(
      /^A supervisor could not be resolved for your current assignment\./,
      `A supervisor could not be resolved for ${subjectLabel}.`,
    );
}

/**
 * Resolve every pipeline step for the leave subject. Blocks submit when a
 * required supervisor/manager/position/capability pool cannot be assigned.
 */
export async function resolveLeaveCategoryPipelineAssignees(input: {
  employeeId: string;
  organizationId: string;
  steps: LeaveCategoryPipelineStep[];
  /** "this employee" / "you" for error copy. */
  subjectLabel?: string;
}): Promise<ResolveLeaveCategoryPipelineAssigneesResult> {
  const subjectLabel = input.subjectLabel ?? "This employee";
  const assignees: ResolvedPipelineAssignee[] = [];
  let supervisor: ResolvedEmployeeSupervisor | null = null;

  const needsSupervisor = input.steps.some(
    (step) => step.assigneeKind === "IMMEDIATE_SUPERVISOR",
  );
  if (needsSupervisor) {
    supervisor = await resolveEmployeeSupervisor(input.employeeId);
  }

  for (let index = 0; index < input.steps.length; index += 1) {
    const step = input.steps[index]!;
    const sequenceNumber = index + 1;

    if (step.assigneeKind === "IMMEDIATE_SUPERVISOR") {
      if (!supervisor?.supervisorUserId) {
        return {
          ok: false,
          message: supervisorAssigneeMessage(supervisor, subjectLabel),
          assignees,
          supervisor,
        };
      }

      assignees.push({
        sequenceNumber,
        assigneeKind: step.assigneeKind,
        label: step.label ?? null,
        capabilityCode: null,
        positionId: supervisor.supervisorPositionId,
        positionTitle: supervisor.supervisorPositionTitle,
        userId: supervisor.supervisorUserId,
        userEmail: supervisor.supervisorUserEmail,
        userName: supervisor.supervisorUserName,
        employeeId: supervisor.supervisorEmployeeId,
        employeeName: supervisor.supervisorEmployeeName,
        isCapabilityPool: false,
      });
      continue;
    }

    if (step.assigneeKind === "REPORTING_LINE_MANAGER") {
      const manager = await resolveReportingLineManager({
        employeeId: input.employeeId,
        organizationId: input.organizationId,
        excludeEmployeeId: input.employeeId,
      });

      if (!manager.ok) {
        return {
          ok: false,
          message: manager.message,
          assignees,
          supervisor,
        };
      }

      assignees.push({
        sequenceNumber,
        assigneeKind: step.assigneeKind,
        label: step.label ?? null,
        capabilityCode: null,
        ...manager.assignee,
        isCapabilityPool: false,
      });
      continue;
    }

    if (step.assigneeKind === "POSITION") {
      const positionId = step.positionId?.trim() ?? "";
      if (!positionId) {
        return {
          ok: false,
          message: `Leave pipeline step ${sequenceNumber} is missing a position.`,
          assignees,
          supervisor,
        };
      }

      const holder = await resolveFinalApproverByPosition(positionId);
      if (!holder?.userId) {
        const detail =
          holder?.issue === "POSITION_NOT_FOUND"
            ? "configured position was not found"
            : holder?.issue === "POSITION_VACANT"
              ? `position (${holder.positionTitle || positionId}) is vacant`
              : `position holder does not have a linked user account`;
        return {
          ok: false,
          message: `Leave pipeline step ${sequenceNumber} could not be assigned: ${detail}.`,
          assignees,
          supervisor,
        };
      }

      assignees.push({
        sequenceNumber,
        assigneeKind: step.assigneeKind,
        label: step.label ?? null,
        capabilityCode: null,
        positionId: holder.positionId,
        positionTitle: holder.positionTitle,
        userId: holder.userId,
        userEmail: holder.userEmail,
        userName: holder.userName,
        employeeId: holder.employeeId,
        employeeName: holder.employeeName,
        isCapabilityPool: false,
      });
      continue;
    }

    // CAPABILITY — pool step (null user); require at least one holder.
    const capabilityCode = step.capabilityCode?.trim() ?? "";
    if (!capabilityCode) {
      return {
        ok: false,
        message: `Leave pipeline step ${sequenceNumber} is missing a capability code.`,
        assignees,
        supervisor,
      };
    }

    const holders = await findUsersWithPermission(
      input.organizationId,
      capabilityCode,
    );
    if (holders.length === 0) {
      return {
        ok: false,
        message: `No users hold the ${capabilityCode} capability required for leave pipeline step ${sequenceNumber}.`,
        assignees,
        supervisor,
      };
    }

    assignees.push({
      sequenceNumber,
      assigneeKind: step.assigneeKind,
      label: step.label ?? null,
      capabilityCode,
      positionId: null,
      positionTitle: null,
      userId: null,
      userEmail: null,
      userName: null,
      employeeId: null,
      employeeName: null,
      isCapabilityPool: true,
    });
  }

  if (assignees.length === 0) {
    return {
      ok: false,
      message: "No leave pipeline steps could be assigned for this request.",
      assignees,
      supervisor,
    };
  }

  return { ok: true, assignees, supervisor };
}

/** Resolve a single snapshot step (used when advancing approve pipelines). */
export async function resolveLeaveCategoryPipelineStepAssignee(input: {
  employeeId: string;
  organizationId: string;
  step: LeaveCategoryPipelineStep;
  sequenceNumber: number;
  subjectLabel?: string;
}): Promise<
  | { ok: true; assignee: ResolvedPipelineAssignee }
  | { ok: false; message: string }
> {
  const resolved = await resolveLeaveCategoryPipelineAssignees({
    employeeId: input.employeeId,
    organizationId: input.organizationId,
    steps: [input.step],
    subjectLabel: input.subjectLabel,
  });

  if (!resolved.ok || resolved.assignees.length === 0) {
    return {
      ok: false,
      message:
        resolved.ok === false
          ? resolved.message
          : "The next leave approver could not be resolved.",
    };
  }

  const assignee = resolved.assignees[0]!;
  return {
    ok: true,
    assignee: { ...assignee, sequenceNumber: input.sequenceNumber },
  };
}
