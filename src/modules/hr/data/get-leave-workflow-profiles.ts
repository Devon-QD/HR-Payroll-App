import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  cloneLeaveCategoryPipelines,
  leaveCategoryPipelinePreviewLine,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  leaveWorkflowProfileAppliesLabel,
  parseLeaveWorkflowProfilePipelines,
  resolveLeaveWorkflowPipeline,
  type LeaveWorkflowPipelineSource,
} from "@/src/modules/hr/lib/leave-workflow-profile";
import { getLeaveCategoryPipelines } from "@/src/modules/hr/data/get-leave-category-pipeline";
import {
  getLeaveRoutingPreviewForEmployee,
  getLeaveRoutingPreviewForPosition,
} from "@/src/modules/hr/data/get-leave-routing-preview";
import { getWorkflowPositionOptions } from "@/src/modules/hr/data/get-workflow-position-options";
import { getPermissionOptions } from "@/src/modules/admin/data/get-access-administration";
import { LEAVE_MANAGE_CAPABILITY_CODE } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

const CAPABILITY_MODULE_KEYS = new Set(["leave", "people", "hr"]);

export type LeaveWorkflowProfileListItem = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  employeeCount: number;
  positionDefaultCount: number;
  updatedAt: string;
  preview: {
    SICK: string;
    VACATION: string;
    PERSONAL: string;
  };
};

export type LeaveWorkflowProfileOption = {
  id: string;
  name: string;
  isActive: boolean;
};

export type EmployeeLeaveWorkflowAssignment = {
  employeeId: string;
  /** Employee FK only — null means no explicit override. */
  assignedProfileId: string | null;
  assignedProfileName: string | null;
  positionDefaultProfileId: string | null;
  positionDefaultProfileName: string | null;
  source: LeaveWorkflowPipelineSource;
  /** Display: profile name, position default, or "Org default". */
  appliesLabel: string;
  profiles: LeaveWorkflowProfileOption[];
  /** Resolved sick / vacation / personal routing when available. */
  routingPreview: LeaveRoutingPreview | null;
};

export async function listLeaveWorkflowProfiles(
  organizationId?: string,
): Promise<LeaveWorkflowProfileListItem[]> {
  const orgId = organizationId ?? (await getSessionOrganizationId());
  if (!orgId) {
    return [];
  }

  const rows = await prisma.leaveWorkflowProfile.findMany({
    where: { organizationId: orgId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      description: true,
      isActive: true,
      categoryPipelines: true,
      updatedAt: true,
      _count: {
        select: {
          employees: { where: staffOnlyEmployeeWhere() },
          defaultForPositions: true,
        },
      },
    },
  });

  return rows.map((row) => {
    const pipelines = parseLeaveWorkflowProfilePipelines(row.categoryPipelines);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isActive: row.isActive,
      employeeCount: row._count.employees,
      positionDefaultCount: row._count.defaultForPositions,
      updatedAt: row.updatedAt.toISOString(),
      preview: {
        SICK: leaveCategoryPipelinePreviewLine(pipelines.SICK),
        VACATION: leaveCategoryPipelinePreviewLine(pipelines.VACATION),
        PERSONAL: leaveCategoryPipelinePreviewLine(pipelines.PERSONAL),
      },
    };
  });
}

/** Active profiles for employee / position assign dropdowns. */
export async function listActiveLeaveWorkflowProfileOptions(
  organizationId?: string,
): Promise<LeaveWorkflowProfileOption[]> {
  const orgId = organizationId ?? (await getSessionOrganizationId());
  // Once leave follows the policies, a different route is an exception in Settings → Approvals.
  if (!orgId || (await isGovernanceLive(orgId))) {
    return [];
  }

  return prisma.leaveWorkflowProfile.findMany({
    where: {
      organizationId: orgId,
      isActive: true,
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      isActive: true,
    },
  });
}

export type PositionLeaveWorkflowAssignment = {
  positionId: string;
  positionTitle: string;
  assignedProfileId: string | null;
  assignedProfileName: string | null;
  appliesLabel: string;
  profiles: LeaveWorkflowProfileOption[];
  routingPreview: LeaveRoutingPreview | null;
};

/**
 * Position default leave workflow (Structure → Position).
 */
export async function getPositionLeaveWorkflowAssignment(
  positionId: string,
): Promise<PositionLeaveWorkflowAssignment | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId || (await isGovernanceLive(organizationId))) {
    return null;
  }

  const [position, profiles, routingPreview] = await Promise.all([
    prisma.position.findFirst({
      where: {
        id: positionId,
        department: { organizationId },
      },
      select: {
        id: true,
        title: true,
        defaultLeaveWorkflowProfileId: true,
        defaultLeaveWorkflowProfile: {
          select: {
            id: true,
            name: true,
            isActive: true,
          },
        },
      },
    }),
    listActiveLeaveWorkflowProfileOptions(organizationId),
    getLeaveRoutingPreviewForPosition(positionId),
  ]);

  if (!position) {
    return null;
  }

  const activeDefault =
    position.defaultLeaveWorkflowProfile?.isActive === true
      ? position.defaultLeaveWorkflowProfile
      : null;

  return {
    positionId: position.id,
    positionTitle: position.title,
    assignedProfileId: activeDefault?.id ?? null,
    assignedProfileName: activeDefault?.name ?? null,
    appliesLabel: activeDefault
      ? `${activeDefault.name} (position default)`
      : "Org default",
    profiles,
    routingPreview,
  };
}

/**
 * What leave workflow applies for an employee (Overview / assign dialog).
 */
export async function getEmployeeLeaveWorkflowAssignment(
  employeeId: string,
): Promise<EmployeeLeaveWorkflowAssignment | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId || (await isGovernanceLive(organizationId))) {
    return null;
  }

  const [employee, profiles, orgPipelines, routingPreview] = await Promise.all([
    // board-allowed: one record by id
    prisma.employee.findFirst({
      where: { id: employeeId, organizationId },
      select: {
        id: true,
        leaveWorkflowProfileId: true,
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
    }),
    listActiveLeaveWorkflowProfileOptions(organizationId),
    getLeaveCategoryPipelines(organizationId),
    getLeaveRoutingPreviewForEmployee(employeeId),
  ]);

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

  const resolution = resolveLeaveWorkflowPipeline({
    category: "VACATION",
    employeeProfile,
    positionDefaultProfile: positionDefault,
    orgPipelines,
  });

  return {
    employeeId: employee.id,
    assignedProfileId: employee.leaveWorkflowProfileId,
    assignedProfileName: employee.leaveWorkflowProfile?.name ?? null,
    positionDefaultProfileId: positionDefault?.id ?? null,
    positionDefaultProfileName: positionDefault?.name ?? null,
    source: resolution.source,
    appliesLabel: leaveWorkflowProfileAppliesLabel({
      source: resolution.source,
      profileName: resolution.profileName,
    }),
    profiles,
    routingPreview,
  };
}

export async function getLeaveWorkflowProfileById(id: string): Promise<{
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  categoryPipelines: LeaveCategoryPipelines;
  updatedAt: string;
  employeeCount: number;
} | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return null;
  }

  const row = await prisma.leaveWorkflowProfile.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      name: true,
      description: true,
      isActive: true,
      categoryPipelines: true,
      updatedAt: true,
      _count: { select: { employees: { where: staffOnlyEmployeeWhere() } } },
    },
  });

  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    categoryPipelines: parseLeaveWorkflowProfilePipelines(row.categoryPipelines),
    updatedAt: row.updatedAt.toISOString(),
    employeeCount: row._count.employees,
  };
}

export async function getLeaveWorkflowProfileFormPageData(profileId?: string) {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    throw new Error("We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.");
  }

  const [orgPipelines, positions, permissions, profile] = await Promise.all([
    getLeaveCategoryPipelines(organizationId),
    getWorkflowPositionOptions(organizationId),
    getPermissionOptions(),
    profileId ? getLeaveWorkflowProfileById(profileId) : Promise.resolve(null),
  ]);

  const capabilities = permissions
    .filter(
      (permission) =>
        CAPABILITY_MODULE_KEYS.has(permission.moduleKey) ||
        permission.code.startsWith("leave.") ||
        permission.code.startsWith("people."),
    )
    .map((permission) => ({
      code: permission.code,
      name: permission.name,
    }));

  if (
    !capabilities.some(
      (capability) => capability.code === LEAVE_MANAGE_CAPABILITY_CODE,
    )
  ) {
    capabilities.unshift({
      code: LEAVE_MANAGE_CAPABILITY_CODE,
      name: "Leave managers",
    });
  }

  return {
    organizationId,
    orgPipelines: cloneLeaveCategoryPipelines(orgPipelines),
    positions,
    capabilities,
    profile,
  };
}

export type LeaveWorkflowProfileFormPageData = Awaited<
  ReturnType<typeof getLeaveWorkflowProfileFormPageData>
>;
