import { describe, expect, it } from "vitest";

import {
  proposeReportingLinesForOrgPlacement,
  snapshotOrgNarrative,
} from "@/src/modules/hr/lib/job-description-org-placement";

describe("proposeReportingLinesForOrgPlacement", () => {
  const current = [
    { id: "manager", reportsToPositionId: "gm" },
    { id: "senior-ict", reportsToPositionId: "manager" },
    { id: "ict-tech", reportsToPositionId: "senior-ict" },
    { id: "clerk", reportsToPositionId: "senior-ict" },
    { id: "gm", reportsToPositionId: null },
  ];

  it("reparents former reports to the new manager", () => {
    const proposed = proposeReportingLinesForOrgPlacement({
      positionId: "senior-ict",
      reportsToPositionId: "manager",
      supervisedPositionIds: ["ict-tech"],
      current,
    });

    expect(proposed.ok).toBe(true);
    if (!proposed.ok) {
      return;
    }

    expect(proposed.next.get("senior-ict")).toBe("manager");
    expect(proposed.next.get("ict-tech")).toBe("senior-ict");
    expect(proposed.next.get("clerk")).toBe("manager");
  });

  it("promotes a current report without creating a self-loop", () => {
    const proposed = proposeReportingLinesForOrgPlacement({
      positionId: "senior-ict",
      reportsToPositionId: "ict-tech",
      supervisedPositionIds: ["clerk"],
      current,
    });

    expect(proposed.ok).toBe(true);
    if (!proposed.ok) {
      return;
    }

    expect(proposed.next.get("senior-ict")).toBe("ict-tech");
    expect(proposed.next.get("ict-tech")).toBe("manager");
    expect(proposed.next.get("clerk")).toBe("senior-ict");
  });

  it("rejects a circular manager and supervisee pair", () => {
    const proposed = proposeReportingLinesForOrgPlacement({
      positionId: "senior-ict",
      reportsToPositionId: "ict-tech",
      supervisedPositionIds: ["ict-tech"],
      current,
    });

    expect(proposed).toEqual({
      ok: false,
      message:
        "This reporting relationship would create a circular organizational structure.",
    });
  });
});

describe("snapshotOrgNarrative", () => {
  it("formats reporting labels from selected roles", () => {
    expect(
      snapshotOrgNarrative({
        departmentName: "Information and Communication Technology",
        subDepartmentName: "Information and Communication Technology",
        reportsToTitle: "Manager",
        reportsToDepartmentName: "Finance and Administration",
        headOfDepartmentTitle: "Manager",
        headOfDepartmentDepartmentName: "Finance and Administration",
        supervisedTitles: ["ICT Technician", "Clerical Assistant"],
      }),
    ).toEqual({
      reportsTo: "Manager, Finance and Administration",
      headOfDepartment: "Manager, Finance and Administration",
      subDepartment: null,
      supervisoryResponsibility: "ICT Technician\nClerical Assistant",
    });
  });
});
