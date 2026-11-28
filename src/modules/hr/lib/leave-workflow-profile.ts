/**
 * Named leave workflow profiles — full categoryPipelines templates assigned
 * per employee (or position default). Complements org DomainSetting pipelines.
 *
 * Keep free of Prisma / Node imports — shared by tests and server resolvers.
 */

import {
  cloneLeaveCategoryPipelines,
  getPipelineForCategory,
  parseLeaveCategoryPipelines,
  resolveLeaveCategoryPipelineKey,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";

export const LEAVE_WORKFLOW_PIPELINE_SOURCES = [
  "employee_profile",
  "position_default",
  "org_category",
] as const;

export type LeaveWorkflowPipelineSource =
  (typeof LEAVE_WORKFLOW_PIPELINE_SOURCES)[number];

export type LeaveWorkflowProfileCandidate = {
  id: string;
  name: string;
  isActive: boolean;
  categoryPipelines: LeaveCategoryPipelines;
};

export type LeaveWorkflowPipelineResolution = {
  source: LeaveWorkflowPipelineSource;
  profileId: string | null;
  profileName: string | null;
  category: LeaveCategoryPipelineKey;
  pipeline: LeaveCategoryPipeline;
  /** Full pipelines map that supplied the chosen category pipeline. */
  pipelines: LeaveCategoryPipelines;
};

/**
 * Resolution order (lean v1):
 * 1. Employee’s assigned profile when active
 * 2. else Position default profile when active
 * 3. else org category pipelines for the leave type’s category
 *
 * Inactive or missing profiles fall through. Category kind (ACKNOWLEDGE vs
 * APPROVE) comes from whichever pipelines map wins — SICK/VACATION/… keys
 * are unchanged from org defaults when cloning a profile.
 */
export function resolveLeaveWorkflowPipeline(input: {
  category: LeaveCategoryPipelineKey | string | null | undefined;
  employeeProfile: LeaveWorkflowProfileCandidate | null | undefined;
  positionDefaultProfile: LeaveWorkflowProfileCandidate | null | undefined;
  orgPipelines: LeaveCategoryPipelines;
}): LeaveWorkflowPipelineResolution {
  const category = resolveLeaveCategoryPipelineKey(input.category);
  const orgPipelines = cloneLeaveCategoryPipelines(input.orgPipelines);

  const employee = usableProfile(input.employeeProfile);
  if (employee) {
    return {
      source: "employee_profile",
      profileId: employee.id,
      profileName: employee.name,
      category,
      pipelines: employee.categoryPipelines,
      pipeline: getPipelineForCategory(employee.categoryPipelines, category),
    };
  }

  const positionDefault = usableProfile(input.positionDefaultProfile);
  if (positionDefault) {
    return {
      source: "position_default",
      profileId: positionDefault.id,
      profileName: positionDefault.name,
      category,
      pipelines: positionDefault.categoryPipelines,
      pipeline: getPipelineForCategory(positionDefault.categoryPipelines, category),
    };
  }

  return {
    source: "org_category",
    profileId: null,
    profileName: null,
    category,
    pipelines: orgPipelines,
    pipeline: getPipelineForCategory(orgPipelines, category),
  };
}

function usableProfile(
  profile: LeaveWorkflowProfileCandidate | null | undefined,
): LeaveWorkflowProfileCandidate | null {
  if (!profile || !profile.isActive) {
    return null;
  }
  if (!profile.id || !profile.name) {
    return null;
  }
  return {
    id: profile.id,
    name: profile.name,
    isActive: true,
    categoryPipelines: cloneLeaveCategoryPipelines(profile.categoryPipelines),
  };
}

/** Parse profile JSON column into a full categoryPipelines map. */
export function parseLeaveWorkflowProfilePipelines(
  value: unknown,
): LeaveCategoryPipelines {
  return parseLeaveCategoryPipelines(value);
}

export function leaveWorkflowPipelineSourceLabel(
  source: LeaveWorkflowPipelineSource,
): string {
  switch (source) {
    case "employee_profile":
      return "Employee profile";
    case "position_default":
      return "Position default";
    case "org_category":
      return "Organization default";
  }
}

/**
 * Employee Overview / pulse label: named profile, position default, or Org default.
 */
export function leaveWorkflowProfileAppliesLabel(input: {
  source: LeaveWorkflowPipelineSource;
  profileName: string | null;
}): string {
  switch (input.source) {
    case "employee_profile":
      return input.profileName?.trim() || "Assigned profile";
    case "position_default":
      return input.profileName?.trim()
        ? `${input.profileName.trim()} (position default)`
        : "Position default";
    case "org_category":
      return "Org default";
  }
}
