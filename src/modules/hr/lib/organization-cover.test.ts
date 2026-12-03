import { describe, expect, it } from "vitest";

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { buildPeopleTree } from "@/src/modules/hr/lib/organization-people-tree";
import {
  approverFor,
  buildApprovalPath,
  peopleWithoutBackup,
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
      { userId: "u-blake", name: "Blake Moss", employeeId: "e-blake", positionTitle: "CLERK" },
      { userId: "u-drew", name: "Drew Pine", employeeId: "e-drew", positionTitle: "CLERK" },
    ],
    userIdByEmployeeId: {
      "e-taylor": "u-taylor",
      "e-avery": "u-avery",
      "e-casey": "u-casey",
      "e-blake": "u-blake",
      "e-drew": "u-drew",
    },
    backups: {},
    awayUserIds: [],
    ...over,
  };
}

describe("approverFor", () => {
  const positions = chart();
  const clerk = positions.get("clerk")!;

  it("follows each person's own line in a shared position", () => {
    expect(approverFor({ position: clerk, holder: clerk.holders[0]!, positions, directory: directory() })?.name).toBe("Avery Lee");
    expect(approverFor({ position: clerk, holder: clerk.holders[1]!, positions, directory: directory() })?.name).toBe("Casey Hale");
  });

  it("is HR (null) when the line ends at the Board", () => {
    const positions2 = chart();
    positions2.set("gm", { ...positions2.get("gm")!, reportsToPositionId: "board" });
    const gm = positions2.get("gm")!;
    expect(approverFor({ position: gm, holder: gm.holders[0]!, positions: positions2, directory: directory() })).toBeNull();
  });

  it("passes over a vacant manager position", () => {
    const positions2 = chart();
    positions2.set("ops", { ...positions2.get("ops")!, holders: [] });
    const clerk2 = positions2.get("clerk")!;
    expect(approverFor({ position: clerk2, holder: clerk2.holders[0]!, positions: positions2, directory: directory() })?.name).toBe(
      "Taylor Reid",
    );
  });
});

describe("buildApprovalPath", () => {
  const positions = chart();
  const clerk = positions.get("clerk")!;
  const blake = clerk.holders[0]!;

  it("approver → next up → HR when no backup is set", () => {
    const path = buildApprovalPath({ position: clerk, holder: blake, positions, directory: directory() });
    expect(path.map((s) => s.name)).toEqual(["Avery Lee", "Taylor Reid", "HR"]);
    expect(path[1]!.role).toMatch(/If Avery is away/);
  });

  it("puts the person's own backup before the next person up", () => {
    const path = buildApprovalPath({
      position: clerk,
      holder: blake,
      positions,
      directory: directory({ backups: { "e-blake": "u-casey" }, awayUserIds: ["u-avery"] }),
    });
    expect(path.map((s) => s.name)).toEqual(["Avery Lee", "Casey Hale", "Taylor Reid", "HR"]);
    expect(path[0]!.away).toBe(true);
    expect(path[2]!.role).toMatch(/If both are away/);
  });

  it("previews a different backup and line from the window", () => {
    const path = buildApprovalPath({
      position: clerk,
      holder: blake,
      positions,
      directory: directory(),
      reportsToPositionId: "admin",
      backupUserId: "u-taylor",
    });
    expect(path.map((s) => s.name)).toEqual(["Casey Hale", "Taylor Reid", "HR"]);
  });
});

describe("peopleWithoutBackup", () => {
  it("lists people with an approver and no backup, leaving out the Board and the top", () => {
    const names = peopleWithoutBackup(chart(), directory({ backups: { "e-blake": "u-casey" } })).map((e) => e.holder.employeeName);
    expect(names).toEqual(["Avery Lee", "Casey Hale", "Drew Pine"]);
  });
});

describe("buildPeopleTree", () => {
  it("hangs each person under the person they report to; shared positions split", () => {
    const roots = buildPeopleTree(chart());
    const taylor = roots.find((n) => n.holder?.employeeName === "Taylor Reid")!;
    const avery = taylor.children.find((n) => n.holder?.employeeName === "Avery Lee")!;
    const casey = taylor.children.find((n) => n.holder?.employeeName === "Casey Hale")!;
    expect(avery.children.map((n) => n.holder?.employeeName)).toEqual(["Blake Moss"]);
    expect(casey.children.map((n) => n.holder?.employeeName)).toEqual(["Drew Pine"]);
    expect(roots.some((n) => n.kind === "vacant")).toBe(false);
  });

  it("does not show a held position as vacant when its person's line equals the usual line", () => {
    const positions = chart();
    const gm = positions.get("gm")!;
    positions.set("gm", { ...gm, reportsToPositionId: "board", holders: [{ ...gm.holders[0]!, reportsToPositionId: "board" }] });
    const roots = buildPeopleTree(positions);
    expect(roots.filter((n) => n.kind === "vacant")).toEqual([]);
    expect(roots[0]!.holder?.employeeName).toBe("Taylor Reid");
  });

  it("shows a truly empty position as vacant under its manager", () => {
    const positions = chart();
    positions.set("spare", { ...positions.get("admin")!, id: "spare", title: "SPARE", reportsToPositionId: "ops", holders: [] });
    const roots = buildPeopleTree(positions);
    const avery = roots[0]!.children.find((n) => n.holder?.employeeName === "Avery Lee")!;
    expect(avery.children.some((n) => n.kind === "vacant" && n.position.id === "spare")).toBe(true);
  });
});
