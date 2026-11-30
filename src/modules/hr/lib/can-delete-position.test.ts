import { describe, expect, it } from "vitest";

import {
  canDeletePosition,
  formatPositionDeleteConfirmMessage,
  formatPositionDeleteSuccessMessage,
} from "@/src/modules/hr/lib/can-delete-position";

const emptyCounts = {
  currentAssignmentCount: 0,
  seatedEmployeeCount: 0,
  jobDescriptionCount: 0,
  directReportCount: 0,
  leaveAcknowledgementCount: 0,
  employmentContractCount: 0,
  leaveApprovalStepCount: 0,
} as const;

describe("canDeletePosition", () => {
  it("allows empty positions with no cascade", () => {
    expect(
      canDeletePosition({
        title: "Vacant BOA",
        ...emptyCounts,
      }),
    ).toEqual({ allowed: true, cascade: [] });
  });

  it("allows JD-only seats with cascade items", () => {
    const result = canDeletePosition({
      title: "Senior Human Resources Officer",
      ...emptyCounts,
      jobDescriptionCount: 1,
    });

    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.cascade).toEqual([
        {
          key: "jobDescriptions",
          count: 1,
          label: "1 job description",
        },
      ]);
    }
  });

  it("includes reporting overrides in cascade when present", () => {
    const result = canDeletePosition({
      title: "Vacant BOA",
      ...emptyCounts,
      assignmentReportingOverrideCount: 2,
    });

    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.cascade).toHaveLength(1);
      expect(result.cascade[0]?.key).toBe("assignmentReportingOverrides");
    }
  });

  it("blocks when employees are assigned even if JDs exist", () => {
    const result = canDeletePosition({
      title: "BOA",
      ...emptyCounts,
      currentAssignmentCount: 2,
      seatedEmployeeCount: 2,
      jobDescriptionCount: 1,
    });

    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.blockers.some((item) => item.includes("assignment"))).toBe(
        true,
      );
      expect(result.reason).toContain("Prefer deactivating");
    }
  });

  it("blocks when appraisals are linked", () => {
    const result = canDeletePosition({
      title: "BOA",
      ...emptyCounts,
      jobDescriptionCount: 1,
      appraisalCount: 1,
    });

    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.blockers.some((item) => item.includes("appraisal"))).toBe(
        true,
      );
    }
  });

  it("blocks synthetic chart units", () => {
    const result = canDeletePosition({
      title: "Board",
      isChartUnit: true,
      ...emptyCounts,
    });

    expect(result.allowed).toBe(false);
  });
});

describe("formatPositionDeleteConfirmMessage", () => {
  it("names cascade removals in the confirm copy", () => {
    const message = formatPositionDeleteConfirmMessage("Senior HR Officer", [
      {
        key: "jobDescriptions",
        count: 1,
        label: "1 job description",
      },
    ]);

    expect(message).toContain("1 job description will be permanently deleted");
    expect(message).toContain("Senior HR Officer");
  });
});

describe("formatPositionDeleteSuccessMessage", () => {
  it("lists cascade removals on success", () => {
    expect(
      formatPositionDeleteSuccessMessage("Senior HR Officer", [
        {
          key: "jobDescriptions",
          count: 1,
          label: "1 job description",
        },
      ]),
    ).toContain("also removed: 1 job description");
  });
});
