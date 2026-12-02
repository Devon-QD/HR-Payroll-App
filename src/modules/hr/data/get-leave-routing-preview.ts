import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getLeaveCategoryPipelines } from "@/src/modules/hr/data/get-leave-category-pipeline";
import { resolveLeaveCategoryPipelineAssignees } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import {
  describeSupervisorResolutionIssue,
  resolveEmployeeSupervisor,
} from "@/src/modules/hr/data/resolve-employee-supervisor";
import {
  LEAVE_CATEGORY_PIPELINE_KEYS,
  type LeaveCategoryPipelineKey,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  buildLeaveRoutingCategoryPreview,
  buildLeaveRoutingPreview,
  formatLeaveRoutingActor,
  type LeaveRoutingHolderSupervisor,
  type LeaveRoutingPreview,
  type LeaveRoutingPreviewStep,
} from "@/src/modules/hr/lib/leave-routing-preview";
import {
  leaveWorkflowProfileAppliesLabel,
  parseLeaveWorkflowProfilePipelines,
  resolveLeaveWorkflowPipeline,
} from "@/src/modules/hr/lib/leave-workflow-profile";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

const PREVIEW_CATEGORIES: LeaveCategoryPipelineKey[] = [
  "SICK",
  "VACATION",
  "PERSONAL",
];

async function resolveSubjectEmployeeIdForPosition(
  positionId: string,
  organizationId: string,
): Promise<string | null> {
  const position = await prisma.position.findFirst({
    where: {
      id: positionId,
      department: { organizationId },
    },
    select: {
      assignments: {
        where: { isCurrent: true },
        orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
        take: 1,
        select: { employeeId: true },
      },
      employees: {
        where: {
          isArchived: false,
          employmentStatus: { in: ["ACTIVE", "ON_LEAVE", "SUSPENDED"] },
          ...staffOnlyEmployeeWhere(),
        },
        take: 1,
        select: { id: true },
      },
    },
  });

  return (
    position?.assignments[0]?.employeeId ?? position?.employees[0]?.id ?? null
  );
}

async function loadWorkflowContext(input: {
  organizationId: string;
  employeeId: string | null;
  positionId: string | null;
}) {
  const orgPipelines = await getLeaveCategoryPipelines(input.organizationId);

  if (input.employeeId) {
    // board-allowed: one record by id; leave routing itself refuses Board members
    const employee = await prisma.employee.findFirst({
      where: { id: input.employeeId, organizationId: input.organizationId },
      select: {
        id: true,
        leaveWorkflowProfile: {
          select: {
            id: true,
            name: true,
            isActive: true,
            categoryPipelines: true,
          },
        },
        position: {
          select: {
            id: true,
            defaultLeaveWorkflowProfile: {
              select: {
                id: true,
                name: true,
                isActive: true,
                categoryPipelines: true,
              },
            },
          },
        },
      },
    });

    if (!employee) {
      return null;
    }

    const employeeProfile = employee.leaveWorkflowProfile
      ? {
          id: employee.leaveWorkflowProfile.id,
          name: employee.leaveWorkflowProfile.name,
          isActive: employee.leaveWorkflowProfile.isActive,
          categoryPipelines: parseLeaveWorkflowProfilePipelines(
            employee.leaveWorkflowProfile.categoryPipelines,
          ),
        }
      : null;

    const positionDefault = employee.position?.defaultLeaveWorkflowProfile
      ? {
          id: employee.position.defaultLeaveWorkflowProfile.id,
          name: employee.position.defaultLeaveWorkflowProfile.name,
          isActive: employee.position.defaultLeaveWorkflowProfile.isActive,
          categoryPipelines: parseLeaveWorkflowProfilePipelines(
            employee.position.defaultLeaveWorkflowProfile.categoryPipelines,
          ),
        }
      : null;

    return {
      employeeId: employee.id,
      positionId: employee.position?.id ?? input.positionId,
      employeeProfile,
      positionDefault,
      orgPipelines,
    };
  }

  if (!input.positionId) {
    return null;
  }

  const position = await prisma.position.findFirst({
    where: {
      id: input.positionId,
      department: { organizationId: input.organizationId },
    },
    select: {
      id: true,
      defaultLeaveWorkflowProfile: {
        select: {
          id: true,
          name: true,
          isActive: true,
          categoryPipelines: true,
        },
      },
    },
  });

  if (!position) {
    return null;
  }

  const positionDefault = position.defaultLeaveWorkflowProfile
    ? {
        id: position.defaultLeaveWorkflowProfile.id,
        name: position.defaultLeaveWorkflowProfile.name,
        isActive: position.defaultLeaveWorkflowProfile.isActive,
        categoryPipelines: parseLeaveWorkflowProfilePipelines(
          position.defaultLeaveWorkflowProfile.categoryPipelines,
        ),
      }
    : null;

  return {
    employeeId: null as string | null,
    positionId: position.id,
    employeeProfile: null,
    positionDefault,
    orgPipelines,
  };
}

function structuralSteps(
  pipeline: ReturnType<typeof resolveLeaveWorkflowPipeline>["pipeline"],
): LeaveRoutingPreviewStep[] {
  return pipeline.steps.map((step, index) => ({
    sequenceNumber: index + 1,
    assigneeKind: step.assigneeKind,
    label: step.label?.trim() || step.assigneeKind,
    actor: formatLeaveRoutingActor({
      assigneeKind: step.assigneeKind,
      capabilityCode: step.capabilityCode,
      isCapabilityPool: step.assigneeKind === "CAPABILITY",
      positionTitle:
        step.assigneeKind === "POSITION" ? "Named position" : null,
      unresolved: step.assigneeKind !== "CAPABILITY",
    }),
    ok: step.assigneeKind === "CAPABILITY",
  }));
}

async function buildCategoriesForSubject(input: {
  organizationId: string;
  employeeId: string | null;
  employeeProfile: Parameters<
    typeof resolveLeaveWorkflowPipeline
  >[0]["employeeProfile"];
  positionDefault: Parameters<
    typeof resolveLeaveWorkflowPipeline
  >[0]["positionDefaultProfile"];
  orgPipelines: Awaited<ReturnType<typeof getLeaveCategoryPipelines>>;
}): Promise<LeaveRoutingPreview["categories"]> {
  const categories: LeaveRoutingPreview["categories"] = [];

  for (const category of PREVIEW_CATEGORIES) {
    const resolution = resolveLeaveWorkflowPipeline({
      category,
      employeeProfile: input.employeeProfile,
      positionDefaultProfile: input.positionDefault,
      orgPipelines: input.orgPipelines,
    });

    if (!input.employeeId) {
      categories.push(
        buildLeaveRoutingCategoryPreview({
          category,
          pipeline: resolution.pipeline,
          steps: structuralSteps(resolution.pipeline),
          issue:
            "Assign an employee to this position to resolve named approvers.",
        }),
      );
      continue;
    }

    const resolved = await resolveLeaveCategoryPipelineAssignees({
      employeeId: input.employeeId,
      organizationId: input.organizationId,
      steps: resolution.pipeline.steps,
      subjectLabel: "This employee",
    });

    const escalationNote =
      resolved.supervisor?.escalatedFromImmediate
        ? `Escalated ${resolved.supervisor.hopsEscalated} hop(s) from immediate reports-to`
        : resolved.supervisor?.isActingSupervisor
          ? "Acting supervisor"
          : null;

    const steps: LeaveRoutingPreviewStep[] = resolved.assignees.map(
      (assignee) => {
        let actor = formatLeaveRoutingActor({
          assigneeKind: assignee.assigneeKind,
          employeeName: assignee.employeeName,
          userName: assignee.userName,
          positionTitle: assignee.positionTitle,
          capabilityCode: assignee.capabilityCode,
          isCapabilityPool: assignee.isCapabilityPool,
        });
        if (
          assignee.assigneeKind === "IMMEDIATE_SUPERVISOR" &&
          escalationNote
        ) {
          actor = `${actor} (${escalationNote})`;
        }
        return {
          sequenceNumber: assignee.sequenceNumber,
          assigneeKind: assignee.assigneeKind,
          label: assignee.label?.trim() || assignee.assigneeKind,
          actor,
          ok: true,
        };
      },
    );

    // Fill unresolved trailing steps when resolution failed mid-pipeline.
    if (!resolved.ok) {
      for (
        let index = steps.length;
        index < resolution.pipeline.steps.length;
        index += 1
      ) {
        const step = resolution.pipeline.steps[index]!;
        steps.push({
          sequenceNumber: index + 1,
          assigneeKind: step.assigneeKind,
          label: step.label?.trim() || step.assigneeKind,
          actor: formatLeaveRoutingActor({
            assigneeKind: step.assigneeKind,
            capabilityCode: step.capabilityCode,
            isCapabilityPool: step.assigneeKind === "CAPABILITY",
            unresolved: true,
          }),
          ok: false,
        });
      }
    }

    categories.push(
      buildLeaveRoutingCategoryPreview({
        category,
        pipeline: resolution.pipeline,
        steps,
        issue: resolved.ok ? null : resolved.message,
      }),
    );
  }

  return categories;
}

export async function getLeaveRoutingPreviewForEmployee(
  employeeId: string,
): Promise<LeaveRoutingPreview | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const context = await loadWorkflowContext({
    organizationId,
    employeeId,
    positionId: null,
  });
  if (!context) {
    return null;
  }

  const vacationResolution = resolveLeaveWorkflowPipeline({
    category: "VACATION",
    employeeProfile: context.employeeProfile,
    positionDefaultProfile: context.positionDefault,
    orgPipelines: context.orgPipelines,
  });

  const categories = await buildCategoriesForSubject({
    organizationId,
    employeeId: context.employeeId,
    employeeProfile: context.employeeProfile,
    positionDefault: context.positionDefault,
    orgPipelines: context.orgPipelines,
  });

  return buildLeaveRoutingPreview({
    subjectKey: `employee:${employeeId}`,
    source: vacationResolution.source,
    profileName: vacationResolution.profileName,
    appliesLabel: leaveWorkflowProfileAppliesLabel({
      source: vacationResolution.source,
      profileName: vacationResolution.profileName,
    }),
    categories,
  });
}

async function loadHolderSupervisorSummaries(
  positionId: string,
  organizationId: string,
): Promise<LeaveRoutingHolderSupervisor[]> {
  const position = await prisma.position.findFirst({
    where: {
      id: positionId,
      department: { organizationId },
    },
    select: {
      assignments: {
        where: { isCurrent: true },
        orderBy: [{ isActing: "desc" }, { startDate: "asc" }],
        select: {
          isActing: true,
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              preferredName: true,
            },
          },
        },
      },
    },
  });

  if (!position || position.assignments.length === 0) {
    return [];
  }

  const summaries: LeaveRoutingHolderSupervisor[] = [];

  for (const assignment of position.assignments) {
    const employee = assignment.employee;
    const employeeName =
      employee.preferredName?.trim() ||
      `${employee.firstName} ${employee.lastName}`;
    const supervisor = await resolveEmployeeSupervisor(employee.id);

    if (!supervisor || supervisor.resolutionIssue) {
      summaries.push({
        employeeId: employee.id,
        employeeName,
        isActing: assignment.isActing,
        usedAssignmentReportingOverride:
          supervisor?.usedAssignmentReportingOverride ?? false,
        supervisorLabel: describeSupervisorResolutionIssue(supervisor),
        ok: false,
      });
      continue;
    }

    const supervisorPerson =
      supervisor.supervisorEmployeeName ??
      supervisor.supervisorUserName ??
      "Unresolved";
    const overrideNote = supervisor.usedAssignmentReportingOverride
      ? " (assignment override)"
      : "";

    summaries.push({
      employeeId: employee.id,
      employeeName,
      isActing: assignment.isActing,
      usedAssignmentReportingOverride:
        supervisor.usedAssignmentReportingOverride,
      supervisorLabel: `${supervisorPerson} · ${supervisor.supervisorPositionTitle}${overrideNote}`,
      ok: Boolean(supervisor.supervisorUserId),
    });
  }

  return summaries;
}

export async function getLeaveRoutingPreviewForPosition(
  positionId: string,
): Promise<LeaveRoutingPreview | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const employeeId = await resolveSubjectEmployeeIdForPosition(
    positionId,
    organizationId,
  );

  const context = await loadWorkflowContext({
    organizationId,
    employeeId,
    positionId,
  });
  if (!context) {
    return null;
  }

  const vacationResolution = resolveLeaveWorkflowPipeline({
    category: "VACATION",
    employeeProfile: context.employeeProfile,
    positionDefaultProfile: context.positionDefault,
    orgPipelines: context.orgPipelines,
  });

  const [categories, holderSupervisors] = await Promise.all([
    buildCategoriesForSubject({
      organizationId,
      employeeId: context.employeeId,
      employeeProfile: context.employeeProfile,
      positionDefault: context.positionDefault,
      orgPipelines: context.orgPipelines,
    }),
    loadHolderSupervisorSummaries(positionId, organizationId),
  ]);

  return buildLeaveRoutingPreview({
    subjectKey: `position:${positionId}`,
    source: vacationResolution.source,
    profileName: vacationResolution.profileName,
    appliesLabel: leaveWorkflowProfileAppliesLabel({
      source: vacationResolution.source,
      profileName: vacationResolution.profileName,
    }),
    categories,
    holderSupervisors:
      holderSupervisors.length > 0 ? holderSupervisors : undefined,
  });
}

/** Ensure preview categories stay a subset of known keys (type guard helper). */
export function isPreviewCategory(
  key: string,
): key is LeaveCategoryPipelineKey {
  return (LEAVE_CATEGORY_PIPELINE_KEYS as readonly string[]).includes(key);
}
