import { describe, expect, it } from "vitest";

import {
  cloneLeaveCategoryPipelines,
  defaultLeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  leaveWorkflowPipelineSourceLabel,
  leaveWorkflowProfileAppliesLabel,
  resolveLeaveWorkflowPipeline,
  type LeaveWorkflowProfileCandidate,
} from "@/src/modules/hr/lib/leave-workflow-profile";

function executiveProfile(): LeaveWorkflowProfileCandidate {
  const pipelines = defaultLeaveCategoryPipelines();
  pipelines.VACATION = {
    kind: "APPROVE",
    steps: [
      {
        assigneeKind: "CAPABILITY",
        capabilityCode: "leave.manage",
        positionId: null,
        label: "Leave managers",
      },
    ],
  };
  pipelines.SICK = {
    kind: "ACKNOWLEDGE",
    steps: [
      {
        assigneeKind: "CAPABILITY",
        capabilityCode: "leave.manage",
        positionId: null,
        label: "Leave managers",
      },
    ],
  };
  return {
    id: "prof_exec",
    name: "Executive",
    isActive: true,
    categoryPipelines: pipelines,
  };
}

function fieldStaffProfile(): LeaveWorkflowProfileCandidate {
  const pipelines = defaultLeaveCategoryPipelines();
  pipelines.VACATION = {
    kind: "APPROVE",
    steps: [
      {
        assigneeKind: "IMMEDIATE_SUPERVISOR",
        capabilityCode: null,
        positionId: null,
        label: "Immediate supervisor",
      },
      {
        assigneeKind: "POSITION",
        capabilityCode: null,
        positionId: "pos_ops",
        label: "Ops lead",
      },
    ],
  };
  return {
    id: "prof_field",
    name: "Field staff",
    isActive: true,
    categoryPipelines: pipelines,
  };
}

describe("resolveLeaveWorkflowPipeline", () => {
  const orgPipelines = defaultLeaveCategoryPipelines();

  it("uses employee profile over position default and org", () => {
    const resolved = resolveLeaveWorkflowPipeline({
      category: "VACATION",
      employeeProfile: executiveProfile(),
      positionDefaultProfile: fieldStaffProfile(),
      orgPipelines,
    });

    expect(resolved.source).toBe("employee_profile");
    expect(resolved.profileId).toBe("prof_exec");
    expect(resolved.profileName).toBe("Executive");
    expect(resolved.category).toBe("VACATION");
    expect(resolved.pipeline.kind).toBe("APPROVE");
    expect(resolved.pipeline.steps).toHaveLength(1);
    expect(resolved.pipeline.steps[0]?.assigneeKind).toBe("CAPABILITY");
  });

  it("uses position default when employee has no profile", () => {
    const resolved = resolveLeaveWorkflowPipeline({
      category: "VACATION",
      employeeProfile: null,
      positionDefaultProfile: fieldStaffProfile(),
      orgPipelines,
    });

    expect(resolved.source).toBe("position_default");
    expect(resolved.profileId).toBe("prof_field");
    expect(resolved.pipeline.steps).toHaveLength(2);
    expect(resolved.pipeline.steps[1]?.positionId).toBe("pos_ops");
  });

  it("falls back to org category pipelines", () => {
    const resolved = resolveLeaveWorkflowPipeline({
      category: "SICK",
      employeeProfile: null,
      positionDefaultProfile: null,
      orgPipelines,
    });

    expect(resolved.source).toBe("org_category");
    expect(resolved.profileId).toBeNull();
    expect(resolved.profileName).toBeNull();
    expect(resolved.pipeline.kind).toBe("ACKNOWLEDGE");
    expect(resolved.pipeline.steps).toHaveLength(
      orgPipelines.SICK.steps.length,
    );
  });

  it("skips inactive employee profile and uses position default", () => {
    const inactive = {
      ...executiveProfile(),
      isActive: false,
    };

    const resolved = resolveLeaveWorkflowPipeline({
      category: "VACATION",
      employeeProfile: inactive,
      positionDefaultProfile: fieldStaffProfile(),
      orgPipelines,
    });

    expect(resolved.source).toBe("position_default");
    expect(resolved.profileId).toBe("prof_field");
  });

  it("skips inactive position default and uses org", () => {
    const inactive = {
      ...fieldStaffProfile(),
      isActive: false,
    };

    const resolved = resolveLeaveWorkflowPipeline({
      category: "VACATION",
      employeeProfile: null,
      positionDefaultProfile: inactive,
      orgPipelines,
    });

    expect(resolved.source).toBe("org_category");
    expect(resolved.pipeline.steps).toEqual(
      cloneLeaveCategoryPipelines(orgPipelines).VACATION.steps,
    );
  });

  it("preserves SICK acknowledge kind from the winning profile", () => {
    const resolved = resolveLeaveWorkflowPipeline({
      category: "SICK",
      employeeProfile: executiveProfile(),
      positionDefaultProfile: null,
      orgPipelines,
    });

    expect(resolved.source).toBe("employee_profile");
    expect(resolved.pipeline.kind).toBe("ACKNOWLEDGE");
    expect(resolved.pipeline.steps[0]?.assigneeKind).toBe("CAPABILITY");
  });

  it("maps unknown leave categories to OTHER on the winning map", () => {
    const resolved = resolveLeaveWorkflowPipeline({
      category: "COMPASSIONATE",
      employeeProfile: null,
      positionDefaultProfile: null,
      orgPipelines,
    });

    expect(resolved.category).toBe("OTHER");
    expect(resolved.pipeline.kind).toBe(orgPipelines.OTHER.kind);
  });
});

describe("leaveWorkflowPipelineSourceLabel", () => {
  it("labels each source", () => {
    expect(leaveWorkflowPipelineSourceLabel("employee_profile")).toBe(
      "Employee profile",
    );
    expect(leaveWorkflowPipelineSourceLabel("position_default")).toBe(
      "Position default",
    );
    expect(leaveWorkflowPipelineSourceLabel("org_category")).toBe(
      "Organization default",
    );
  });
});

describe("leaveWorkflowProfileAppliesLabel", () => {
  it("shows Org default when no profile wins", () => {
    expect(
      leaveWorkflowProfileAppliesLabel({
        source: "org_category",
        profileName: null,
      }),
    ).toBe("Org default");
    expect(
      leaveWorkflowProfileAppliesLabel({
        source: "employee_profile",
        profileName: "Executive",
      }),
    ).toBe("Executive");
    expect(
      leaveWorkflowProfileAppliesLabel({
        source: "position_default",
        profileName: "Field staff",
      }),
    ).toBe("Field staff (position default)");
  });
});
