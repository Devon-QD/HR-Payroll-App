import { describe, expect, it } from "vitest";

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import {
  aggregateGovernanceChartUnits,
  applyBoardMemberVisibility,
  partitionBoardUnitReports,
} from "@/src/modules/hr/lib/organization-chart-governance";
import {
  GOVERNANCE_CHART_UNIT_ID,
  GOVERNANCE_CHART_UNIT_TITLE,
} from "@/src/modules/hr/lib/position-chart-group";

function position(input: {
  id: string;
  title: string;
  reportsToPositionId?: string | null;
  chartGroup?: "GOVERNANCE" | null;
  directReports?: OrganizationChartPosition[];
}): OrganizationChartPosition {
  return {
    id: input.id,
    title: input.title,
    code: null,
    description: null,
    departmentId: "d1",
    departmentName: "Ops",
    reportsToPositionId: input.reportsToPositionId ?? null,
    chartGroup: input.chartGroup ?? null,
    updatedAt: "2024-01-01T00:00:00.000Z",
    isActive: true,
    holders: [],
    overrideReports: [],
    directReports: input.directReports ?? [],
  };
}

describe("aggregateGovernanceChartUnits", () => {
  it("keeps the full ops subtree when GM reports to a governance Chairman", () => {
    const staff = position({
      id: "staff",
      title: "Staff",
      reportsToPositionId: "gm",
    });
    const gm = position({
      id: "gm",
      title: "General Manager",
      reportsToPositionId: "chair",
      directReports: [staff],
    });
    const chairman = position({
      id: "chair",
      title: "Chairman of the Board",
      chartGroup: "GOVERNANCE",
      directReports: [gm],
    });

    const result = aggregateGovernanceChartUnits({
      rootPositions: [chairman],
      unassignedPositions: [],
    });

    expect(result.rootPositions).toHaveLength(1);
    const board = result.rootPositions[0]!;
    expect(board.id).toBe(GOVERNANCE_CHART_UNIT_ID);
    expect(board.title).toBe(GOVERNANCE_CHART_UNIT_TITLE);

    const chairSeat = board.directReports.find((node) => node.id === "chair");
    expect(chairSeat).toBeDefined();
    expect(chairSeat!.directReports).toEqual([]);

    const gmUnderBoard = board.directReports.find((node) => node.id === "gm");
    expect(gmUnderBoard).toBeDefined();
    expect(gmUnderBoard!.directReports).toHaveLength(1);
    expect(gmUnderBoard!.directReports[0]!.id).toBe("staff");
    expect(result.governanceMemberIds).toEqual(["chair"]);
  });

  it("does not strip nested staff when multiple ops seats report to Board", () => {
    const a1 = position({
      id: "a1",
      title: "Analyst",
      reportsToPositionId: "dir-a",
    });
    const dirA = position({
      id: "dir-a",
      title: "Director A",
      reportsToPositionId: "chair",
      directReports: [a1],
    });
    const b1 = position({
      id: "b1",
      title: "Clerk",
      reportsToPositionId: "dir-b",
    });
    const dirB = position({
      id: "dir-b",
      title: "Director B",
      reportsToPositionId: "chair",
      directReports: [b1],
    });
    const chairman = position({
      id: "chair",
      title: "Chairman",
      chartGroup: "GOVERNANCE",
      directReports: [dirA, dirB],
    });

    const result = aggregateGovernanceChartUnits({
      rootPositions: [chairman],
      unassignedPositions: [],
    });

    const board = result.rootPositions[0]!;
    const rebuiltA = board.directReports.find((node) => node.id === "dir-a");
    const rebuiltB = board.directReports.find((node) => node.id === "dir-b");

    expect(rebuiltA?.directReports.map((node) => node.id)).toEqual(["a1"]);
    expect(rebuiltB?.directReports.map((node) => node.id)).toEqual(["b1"]);
  });
});

describe("partitionBoardUnitReports", () => {
  it("splits governance seats from ops attachments", () => {
    const chair = position({
      id: "chair",
      title: "Chairman",
      chartGroup: "GOVERNANCE",
    });
    const gm = position({
      id: "gm",
      title: "General Manager",
    });

    const { governanceMembers, opsAttachments } = partitionBoardUnitReports([
      chair,
      gm,
    ]);

    expect(governanceMembers.map((node) => node.id)).toEqual(["chair"]);
    expect(opsAttachments.map((node) => node.id)).toEqual(["gm"]);
  });
});

describe("applyBoardMemberVisibility", () => {
  it("omits individual board seats when includeBoardMembers is false", () => {
    const staff = position({
      id: "staff",
      title: "Staff",
      reportsToPositionId: "gm",
    });
    const gm = position({
      id: "gm",
      title: "General Manager",
      reportsToPositionId: "chair",
      directReports: [staff],
    });
    const chairman = position({
      id: "chair",
      title: "Chairman of the Board",
      chartGroup: "GOVERNANCE",
      directReports: [gm],
    });

    const aggregated = aggregateGovernanceChartUnits({
      rootPositions: [chairman],
      unassignedPositions: [],
    });

    const collapsed = applyBoardMemberVisibility(
      aggregated.rootPositions,
      false,
    );
    const board = collapsed[0]!;
    expect(board.id).toBe(GOVERNANCE_CHART_UNIT_ID);
    expect(board.directReports.map((node) => node.id)).toEqual(["gm"]);
    expect(board.directReports[0]!.directReports.map((n) => n.id)).toEqual([
      "staff",
    ]);
  });

  it("keeps individual board seats when includeBoardMembers is true", () => {
    const chairman = position({
      id: "chair",
      title: "Chairman",
      chartGroup: "GOVERNANCE",
    });
    const aggregated = aggregateGovernanceChartUnits({
      rootPositions: [chairman],
      unassignedPositions: [],
    });

    const expanded = applyBoardMemberVisibility(aggregated.rootPositions, true);
    const board = expanded[0]!;
    expect(board.directReports.some((node) => node.id === "chair")).toBe(true);
  });
});
