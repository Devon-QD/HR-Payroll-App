import { describe, expect, it } from "vitest";

import type { OrganizationChartData } from "@/src/modules/hr/data/get-organization-chart";
import { buildOrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";

function position(input: {
  id: string;
  title: string;
  reportsToPositionId?: string | null;
  holders?: boolean;
}): OrganizationChartData["rootPositions"][number] {
  return {
    id: input.id,
    title: input.title,
    code: null,
    description: null,
    departmentId: "d1",
    departmentName: "Ops",
    reportsToPositionId: input.reportsToPositionId ?? null,
    chartGroup: null,
    updatedAt: "2024-01-01T00:00:00.000Z",
    isActive: true,
    holders:
      input.holders === false
        ? []
        : [
            {
              assignmentId: `a-${input.id}`,
              employeeId: `e-${input.id}`,
              employeeNumber: "1",
              employeeName: "Holder",
              preferredName: null,
              isActing: false,
              assignmentType: "PRIMARY",
              startDate: "2024-01-01",
              reportsToPositionId: null,
            },
          ],
    overrideReports: [],
    directReports: [],
  };
}

describe("buildOrganizationHierarchyHealth", () => {
  it("treats a single occupied root as healthy for reports-to", () => {
    const gm = position({ id: "gm", title: "GM" });
    const staff = position({
      id: "staff",
      title: "Staff",
      reportsToPositionId: "gm",
    });
    gm.directReports = [staff];

    const health = buildOrganizationHierarchyHealth({
      organization: { id: "o", name: "Org" },
      rootPositions: [gm],
      unassignedPositions: [],
      contractSeatMismatches: [],
      totals: {
        departments: 1,
        positions: 2,
        occupiedPositions: 2,
        vacantPositions: 0,
        actingAssignments: 0,
      },
    });

    expect(health.summary.missingReportsTo).toBe(0);
    expect(health.issueCount).toBe(0);
  });

  it("flags missing reports-to and vacant supervisor", () => {
    const vacantMgr = position({
      id: "mgr",
      title: "Manager",
      holders: false,
    });
    const orphan = position({
      id: "orphan",
      title: "Orphan",
      reportsToPositionId: null,
    });
    const report = position({
      id: "report",
      title: "Report",
      reportsToPositionId: "mgr",
    });
    vacantMgr.directReports = [report];

    const health = buildOrganizationHierarchyHealth({
      organization: { id: "o", name: "Org" },
      rootPositions: [vacantMgr, orphan],
      unassignedPositions: [],
      contractSeatMismatches: [],
      totals: {
        departments: 1,
        positions: 3,
        occupiedPositions: 2,
        vacantPositions: 1,
        actingAssignments: 0,
      },
    });

    expect(health.summary.vacantPositions).toBeGreaterThan(0);
    expect(health.summary.vacantSupervisor).toBeGreaterThan(0);
    expect(health.summary.missingReportsTo).toBeGreaterThan(0);
  });

  it("flags live-contract seat mismatches for HR", () => {
    const ca = position({ id: "ca", title: "Clerical Assistant" });
    const health = buildOrganizationHierarchyHealth({
      organization: { id: "o", name: "Org" },
      rootPositions: [ca],
      unassignedPositions: [],
      contractSeatMismatches: [
        {
          employeeId: "e1",
          employeeName: "Jaden Baird",
          employeeNumber: "14",
          assignmentPositionId: "boa",
          assignmentPositionTitle: "Business Operation Assistant",
          contractPositionId: "ca",
          contractPositionTitle: "Clerical Assistant",
          effectiveTitle: "Clerical Assistant",
        },
      ],
      totals: {
        departments: 1,
        positions: 1,
        occupiedPositions: 1,
        vacantPositions: 0,
        actingAssignments: 0,
      },
    });

    expect(health.summary.contractSeatMismatches).toBe(1);
    expect(health.issues.some((issue) => issue.kind === "CONTRACT_SEAT_MISMATCH")).toBe(
      true,
    );
  });
});

describe("buildOrganizationHierarchyHealth — shared positions and the Board", () => {
  const totals = { departments: 1, positions: 3, occupiedPositions: 2, vacantPositions: 1, actingAssignments: 0 };

  it("does not flag a position whose people each report to someone", () => {
    const gm = position({ id: "gm", title: "GM" });
    const clerk = position({ id: "clerk", title: "Clerk" });
    clerk.holders = [
      { ...clerk.holders[0]!, assignmentId: "a1", reportsToPositionId: "gm" },
      { ...clerk.holders[0]!, assignmentId: "a2", employeeId: "e2", reportsToPositionId: "gm" },
    ];
    const health = buildOrganizationHierarchyHealth({
      organization: { id: "o", name: "Org" },
      rootPositions: [gm, clerk],
      unassignedPositions: [],
      contractSeatMismatches: [],
      totals,
    });
    expect(health.issues.filter((i) => i.positionId === "clerk")).toEqual([]);
  });

  it("does not flag reporting to an empty Board seat", () => {
    const chair = { ...position({ id: "chair", title: "Chairman", holders: false }), chartGroup: "GOVERNANCE" as const };
    const gm = position({ id: "gm", title: "GM", reportsToPositionId: "chair" });
    chair.directReports = [gm];
    const health = buildOrganizationHierarchyHealth({
      organization: { id: "o", name: "Org" },
      rootPositions: [chair],
      unassignedPositions: [],
      contractSeatMismatches: [],
      totals,
    });
    expect(health.issues.filter((i) => i.kind === "VACANT_SUPERVISOR")).toEqual([]);
  });
});
