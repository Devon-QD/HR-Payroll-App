import { describe, expect, it } from "vitest";

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import {
  buildCoverRoute,
  managerPositionIds,
  managersWithoutCover,
  type CoverDirectory,
} from "@/src/modules/hr/lib/organization-cover";

function holder(id: string, name: string, reportsToPositionId: string | null = null) {
  return {
    assignmentId: `a-${id}`,
    employeeId: `e-${id}`,
    employeeNumber: id,
    employeeName: name,
    preferredName: null,
    isActing: false,
    assignmentType: "PRIMARY",
    startDate: "2026-01-01",
    reportsToPositionId,
  };
}

function position(
  id: string,
  reportsToPositionId: string | null,
  holders: ReturnType<typeof holder>[],
  extra: Partial<OrganizationChartPosition> = {},
): OrganizationChartPosition {
  return {
    id,
    title: id.toUpperCase(),
    code: null,
    description: null,
    departmentId: "d1",
    departmentName: "Operations",
    reportsToPositionId,
    chartGroup: null,
    isActive: true,
    updatedAt: "2026-01-01T00:00:00.000Z",
    holders,
    overrideReports: [],
    directReports: [],
    ...extra,
  };
}

// GM ← Ops manager (Avery) ← Clerical assistant (Blake usual line, Drew → Admin officer)
//    ← Admin officer (Casey)
function chart() {
  const list = [
    position("gm", null, [holder("taylor", "Taylor Reid")]),
    position("ops", "gm", [holder("avery", "Avery Lee")]),
    position("admin", "gm", [holder("casey", "Casey Hale")]),
    position("clerk", "ops", [holder("blake", "Blake Moss"), holder("drew", "Drew Pine", "admin")]),
    position("board", null, [holder("chair", "Chair Person")], { chartGroup: "GOVERNANCE" }),
  ];
  return new Map(list.map((p) => [p.id, p]));
}

function directory(over: Partial<CoverDirectory> = {}): CoverDirectory {
  return {
    today: "2026-12-03",
    people: [
      { userId: "u-taylor", name: "Taylor Reid", employeeId: "e-taylor", positionTitle: "GM" },
      { userId: "u-avery", name: "Avery Lee", employeeId: "e-avery", positionTitle: "OPS" },
      { userId: "u-casey", name: "Casey Hale", employeeId: "e-casey", positionTitle: "ADMIN" },
    ],
    userIdByEmployeeId: { "e-taylor": "u-taylor", "e-avery": "u-avery", "e-casey": "u-casey" },
    alternates: [],
    handovers: [],
    awayUserIds: [],
    ...over,
  };
}

describe("managerPositionIds", () => {
  it("includes positions people report to, through their own line too", () => {
    expect([...managerPositionIds(chart())].sort()).toEqual(["admin", "gm", "ops"]);
  });
});

describe("buildCoverRoute", () => {
  const positions = chart();
  const avery = positions.get("ops")!.holders[0]!;

  it("goes manager → next up → HR when no cover is set", () => {
    const route = buildCoverRoute({ positionId: "ops", holder: avery, positions, directory: directory() });
    expect(route.map((s) => s.name)).toEqual(["Avery Lee", "Taylor Reid", "HR"]);
    expect(route[1]!.role).toMatch(/If Avery is away/);
  });

  it("puts the cover before the next person up", () => {
    const route = buildCoverRoute({
      positionId: "ops",
      holder: avery,
      positions,
      directory: directory({ alternates: [{ id: "a1", fromUserId: "u-avery", toUserId: "u-casey" }] }),
    });
    expect(route.map((s) => s.name)).toEqual(["Avery Lee", "Casey Hale", "Taylor Reid", "HR"]);
    expect(route[2]!.role).toMatch(/If both are away/);
  });

  it("a hand-over in force today replaces the usual route", () => {
    const route = buildCoverRoute({
      positionId: "ops",
      holder: avery,
      positions,
      directory: directory({
        handovers: [{ id: "h1", fromUserId: "u-avery", toUserId: "u-casey", startsOn: "2026-12-01", endsOn: "2026-12-10" }],
      }),
    });
    expect(route.map((s) => s.name)).toEqual(["Avery Lee", "Casey Hale", "HR"]);
    expect(route[1]!.role).toBe("Approving until 2026-12-10");
  });

  it("ignores a future hand-over and marks who is away", () => {
    const route = buildCoverRoute({
      positionId: "ops",
      holder: avery,
      positions,
      directory: directory({
        awayUserIds: ["u-avery"],
        handovers: [{ id: "h1", fromUserId: "u-avery", toUserId: "u-casey", startsOn: "2026-12-20", endsOn: "2026-12-24" }],
      }),
    });
    expect(route[0]).toMatchObject({ name: "Avery Lee", away: true });
    expect(route.map((s) => s.name)).toEqual(["Avery Lee", "Taylor Reid", "HR"]);
  });

  it("skips Board seats when walking up", () => {
    const positions2 = chart();
    positions2.set("gm", { ...positions2.get("gm")!, reportsToPositionId: "board" });
    const taylor = positions2.get("gm")!.holders[0]!;
    const route = buildCoverRoute({ positionId: "gm", holder: taylor, positions: positions2, directory: directory() });
    expect(route.map((s) => s.name)).toEqual(["Taylor Reid", "HR"]);
  });
});

describe("managersWithoutCover", () => {
  it("lists manager holders with no cover", () => {
    const rows = managersWithoutCover(
      chart(),
      directory({ alternates: [{ id: "a1", fromUserId: "u-avery", toUserId: "u-casey" }] }),
    );
    expect(rows.map((r) => r.employeeName)).toEqual(["Casey Hale", "Taylor Reid"]);
  });
});
