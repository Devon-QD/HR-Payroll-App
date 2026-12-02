import { prisma } from "@/lib/prisma";
import {
  getLeaveCategoryPipelines,
} from "@/src/modules/hr/data/get-leave-category-pipeline";
import {
  snapshotLeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelineSnapshot,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  parseLeaveWorkflowProfilePipelines,
  resolveLeaveWorkflowPipeline,
  type LeaveWorkflowPipelineResolution,
  type LeaveWorkflowProfileCandidate,
} from "@/src/modules/hr/lib/leave-workflow-profile";

function toCandidate(row: {
  id: string;
  name: string;
  isActive: boolean;
  categoryPipelines: unknown;
} | null): LeaveWorkflowProfileCandidate | null {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    isActive: row.isActive,
    categoryPipelines: parseLeaveWorkflowProfilePipelines(row.categoryPipelines),
  };
}

/**
 * Load employee + position profile candidates and org pipelines, then resolve.
 */
export async function resolveLeaveCategoryPipelineForEmployee(input: {
  organizationId: string;
  employeeId: string;
  category: LeaveCategoryPipelineKey | string | null | undefined;
}): Promise<LeaveWorkflowPipelineResolution> {
  const profileSelect = {
    id: true,
    name: true,
    isActive: true,
    categoryPipelines: true,
  } as const;

  const [employee, orgPipelines] = await Promise.all([
    // board-allowed: one record by id; Board leave is refused before routing
    prisma.employee.findFirst({
      where: {
        id: input.employeeId,
        organizationId: input.organizationId,
      },
      select: {
        leaveWorkflowProfileId: true,
        leaveWorkflowProfile: { select: profileSelect },
        position: {
          select: {
            defaultLeaveWorkflowProfile: { select: profileSelect },
          },
        },
        // Prefer current assignment position when present (same as reporting-line).
        assignments: {
          where: { isCurrent: true, positionId: { not: null } },
          orderBy: [{ isActing: "desc" }, { startDate: "desc" }],
          take: 1,
          select: {
            position: {
              select: {
                defaultLeaveWorkflowProfile: { select: profileSelect },
              },
            },
          },
        },
      },
    }),
    getLeaveCategoryPipelines(input.organizationId),
  ]);

  const positionDefault =
    employee?.assignments[0]?.position?.defaultLeaveWorkflowProfile ??
    employee?.position?.defaultLeaveWorkflowProfile ??
    null;

  return resolveLeaveWorkflowPipeline({
    category: input.category,
    employeeProfile: toCandidate(employee?.leaveWorkflowProfile ?? null),
    positionDefaultProfile: toCandidate(positionDefault),
    orgPipelines,
  });
}

/**
 * Snapshot the resolved pipeline at leave submit (employee → position → org).
 * Persist `snapshot` only; `resolution` is diagnostic metadata for callers.
 */
export async function snapshotLeaveCategoryPipelineForEmployee(input: {
  organizationId: string;
  employeeId: string;
  category: LeaveCategoryPipelineKey | string | null | undefined;
  capturedAt?: string;
}): Promise<{
  snapshot: LeaveCategoryPipelineSnapshot;
  resolution: Pick<
    LeaveWorkflowPipelineResolution,
    "source" | "profileId" | "profileName"
  >;
}> {
  const resolution = await resolveLeaveCategoryPipelineForEmployee(input);
  const snapshot = snapshotLeaveCategoryPipeline({
    category: resolution.category,
    pipeline: resolution.pipeline,
    capturedAt: input.capturedAt,
  });

  return {
    snapshot,
    resolution: {
      source: resolution.source,
      profileId: resolution.profileId,
      profileName: resolution.profileName,
    },
  };
}

export type { LeaveCategoryPipelines };
