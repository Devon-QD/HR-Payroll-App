import { describe, expect, it } from "vitest";

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { applyAssignmentOverrideChartPlacement } from "@/src/modules/hr/lib/organization-chart-override-placement";

function position(
  input: Partial<OrganizationChartPosition> &
    Pick<OrganizationChartPosition, "id" | "title">,
): OrganizationChartPosition {
  return {
    id: input.id,
    title: input.title,
    code: null,
    description: null,
    departmentId: input.departmentId ?? "d1",
    departmentName: input.departmentName ?? "Ops",
    reportsToPositionId: input.reportsToPositionId ?? null,
    chartGroup: null,
    isActive: true,
    updatedAt: "2026-01-01T00:00:00.000Z",
    holders: input.holders ?? [],
    overrideReports: input.overrideReports ?? [],
    directReports: input.directReports ?? [],
    isChartUnit: input.isChartUnit,
  };
}

function holder(
  input: Partial<OrganizationChartPosition["holders"][number]> & {
    assignmentId: string;
    employeeName: string;
  },
): OrganizationChartPosition["holders"][number] {
  return {
    assignmentId: input.assignmentId,
    employeeId: input.employeeId ?? input.assignmentId,
    employeeNumber: input.employeeNumber ?? "1",
    employeeName: input.employeeName,
    preferredName: input.preferredName ?? null,
    isActing: false,
    assignmentType: "PRIMARY",
    startDate: "2026-01-01",
    reportsToPositionId: input.reportsToPositionId ?? null,
  };
}

describe("applyAssignmentOverrideChartPlacement", () => {
  it("moves holders with a different line under their manager; same line stays", () => {
    const ict = position({ id: "ict", title: "Manager ICT" });
    const finance = position({ id: "fin", title: "Manager Finance" });
    const ca = position({
      id: "ca",
      title: "Clerical Assistant",
      reportsToPositionId: "ict",
      holders: [
        holder({
          assignmentId: "jaden",
          employeeName: "Jaden Baird",
          reportsToPositionId: "ict",
        }),
        holder({
          assignmentId: "hajaar",
          employeeName: "Hajaar Sample",
          reportsToPositionId: "fin",
        }),
      ],
    });
    const gm = position({
      id: "gm",
      title: "General Manager",
    });
    // Wire tree: CA under ICT by position default; Finance sibling under GM.
    ict.directReports = [ca];
    gm.directReports = [ict, finance];

    const [root] = applyAssignmentOverrideChartPlacement([gm]);
    const placedIct = root!.directReports.find((item) => item.id === "ict")!;
    const placedFin = root!.directReports.find((item) => item.id === "fin")!;

    // Jaden's own line equals the position's line: Jaden stays in the seat.
    const placedCa = placedIct.directReports.find((item) => item.id === "ca")!;
    expect(placedCa.holders.map((h) => h.assignmentId)).toEqual(["jaden"]);
    expect(placedIct.overrideReports).toHaveLength(0);
    expect(placedFin.overrideReports).toHaveLength(1);
    expect(placedFin.overrideReports[0]!.assignmentId).toBe("hajaar");
  });

  it("keeps remaining local holders on the shared seat when only some are overridden", () => {
    const ict = position({ id: "ict", title: "Manager ICT" });
    const finance = position({ id: "fin", title: "Manager Finance" });
    const ca = position({
      id: "ca",
      title: "Clerical Assistant",
      reportsToPositionId: "ict",
      holders: [
        holder({
          assignmentId: "jaden",
          employeeName: "Jaden Baird",
          reportsToPositionId: "fin",
        }),
        holder({
          assignmentId: "local",
          employeeName: "Local Holder",
        }),
      ],
    });
    ict.directReports = [ca];
    const gm = position({
      id: "gm",
      title: "General Manager",
      directReports: [ict, finance],
    });

    const [root] = applyAssignmentOverrideChartPlacement([gm]);
    const placedIct = root!.directReports.find((item) => item.id === "ict")!;
    const placedCa = placedIct.directReports.find((item) => item.id === "ca")!;
    const placedFin = root!.directReports.find((item) => item.id === "fin")!;

    expect(placedCa.holders).toHaveLength(1);
    expect(placedCa.holders[0]!.assignmentId).toBe("local");
    expect(placedFin.overrideReports).toHaveLength(1);
    expect(placedFin.overrideReports[0]!.assignmentId).toBe("jaden");
  });

  it("keeps a true vacancy with no live holders", () => {
    const vacant = position({
      id: "vacant",
      title: "Open Analyst",
      holders: [],
    });
    const mgr = position({
      id: "mgr",
      title: "Manager",
      directReports: [vacant],
    });

    const [root] = applyAssignmentOverrideChartPlacement([mgr]);
    expect(root!.directReports.map((item) => item.id)).toEqual(["vacant"]);
    expect(root!.directReports[0]!.holders).toEqual([]);
  });

  it("hides a single-holder seat when that holder is overridden away", () => {
    const mgr = position({ id: "mgr", title: "Manager" });
    const other = position({ id: "other", title: "Other Manager" });
    const seat = position({
      id: "seat",
      title: "Specialist",
      reportsToPositionId: "mgr",
      holders: [
        holder({
          assignmentId: "only",
          employeeName: "Only Person",
          reportsToPositionId: "other",
        }),
      ],
    });
    mgr.directReports = [seat];
    const gm = position({
      id: "gm",
      title: "GM",
      directReports: [mgr, other],
    });

    const [root] = applyAssignmentOverrideChartPlacement([gm]);
    const placedMgr = root!.directReports.find((item) => item.id === "mgr")!;
    const placedOther = root!.directReports.find((item) => item.id === "other")!;

    expect(placedMgr.directReports).toEqual([]);
    expect(placedOther.overrideReports).toHaveLength(1);
    expect(placedOther.overrideReports[0]!.assignmentId).toBe("only");
  });

  it("keeps an emptied seat when it still has structural direct reports", () => {
    const mgr = position({ id: "mgr", title: "Manager" });
    const other = position({ id: "other", title: "Other Manager" });
    const junior = position({
      id: "junior",
      title: "Junior",
      holders: [holder({ assignmentId: "j1", employeeName: "Junior One" })],
    });
    const seat = position({
      id: "seat",
      title: "Team Lead",
      reportsToPositionId: "mgr",
      holders: [
        holder({
          assignmentId: "lead",
          employeeName: "Lead Away",
          reportsToPositionId: "other",
        }),
      ],
      directReports: [junior],
    });
    mgr.directReports = [seat];
    const gm = position({
      id: "gm",
      title: "GM",
      directReports: [mgr, other],
    });

    const [root] = applyAssignmentOverrideChartPlacement([gm]);
    const placedMgr = root!.directReports.find((item) => item.id === "mgr")!;
    const placedSeat = placedMgr.directReports.find((item) => item.id === "seat")!;

    expect(placedSeat.holders).toEqual([]);
    expect(placedSeat.directReports.map((item) => item.id)).toEqual(["junior"]);
  });

  it("keeps holders on the seat when override target is outside the forest", () => {
    const ca = position({
      id: "ca",
      title: "Clerical Assistant",
      holders: [
        holder({
          assignmentId: "jaden",
          employeeName: "Jaden Baird",
          reportsToPositionId: "missing-manager",
        }),
      ],
    });

    const [placed] = applyAssignmentOverrideChartPlacement([ca]);
    expect(placed!.holders).toHaveLength(1);
    expect(placed!.overrideReports).toEqual([]);
  });

  it("keeps a holder whose own line equals the position's line in the seat (no false vacancy)", () => {
    const chair = position({ id: "chair", title: "Chairman" });
    const gm = position({
      id: "gm",
      title: "General Manager",
      reportsToPositionId: "chair",
      holders: [holder({ assignmentId: "taylor", employeeName: "Taylor Lane", reportsToPositionId: "chair" })],
    });
    chair.directReports = [gm];
    const [root] = applyAssignmentOverrideChartPlacement([chair]);
    expect(root!.overrideReports).toHaveLength(0);
    expect(root!.directReports[0]!.holders.map((h) => h.assignmentId)).toEqual(["taylor"]);
  });
});
