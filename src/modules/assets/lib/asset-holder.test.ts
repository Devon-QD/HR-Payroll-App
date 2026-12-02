import { describe, expect, it } from "vitest";

import {
  assetHolderAssetsHref,
  assetHolderTypeWhere,
  assignmentHolderTypeWhere,
  boardTermFlagLabel,
  boardTermState,
  isBoardHolder,
  parseAssetHolderType,
} from "@/src/modules/assets/lib/asset-holder";
import {
  assigneeOptionLabel,
  filterAssigneeOptions,
} from "@/src/modules/assets/lib/employee-label";

const TODAY = new Date("2026-12-02T12:00:00Z");

const staff = {
  id: "e1",
  employeeNumber: "E001",
  firstName: "Ann",
  lastName: "Staff",
  preferredName: null,
  workforceCategory: "EMPLOYEE",
};
const board = {
  id: "b1",
  employeeNumber: "B001",
  firstName: "Bea",
  lastName: "Director",
  preferredName: null,
  workforceCategory: "BOARD",
};

describe("asset holders: staff and Board", () => {
  it("labels Board holders and links every holder to the Assets holder page", () => {
    expect(isBoardHolder(board)).toBe(true);
    expect(isBoardHolder(staff)).toBe(false);
    expect(isBoardHolder(null)).toBe(false);
    expect(assetHolderAssetsHref(board)).toBe("/assets/holders/b1");
    expect(assetHolderAssetsHref(staff)).toBe("/assets/holders/e1");
  });

  it("parses the holder type filter, defaulting to all", () => {
    expect(parseAssetHolderType(undefined)).toBe("all");
    expect(parseAssetHolderType("junk")).toBe("all");
    expect(parseAssetHolderType("board")).toBe("board");
    expect(parseAssetHolderType("staff")).toBe("staff");
  });

  it("builds holder where-fragments", () => {
    expect(assetHolderTypeWhere("all")).toEqual({});
    expect(assetHolderTypeWhere("board")).toEqual({
      assignedEmployee: { workforceCategory: "BOARD" },
    });
    expect(assetHolderTypeWhere("staff")).toEqual({
      assignedEmployee: { workforceCategory: { not: "BOARD" } },
    });
    expect(assignmentHolderTypeWhere("board")).toEqual({
      employee: { workforceCategory: "BOARD" },
    });
  });

  it("picker: Board label and search by name, number or 'board'", () => {
    expect(assigneeOptionLabel(board)).toBe("B001 — Bea Director · Board");
    expect(assigneeOptionLabel(staff)).toBe("E001 — Ann Staff");
    const all = [staff, board];
    expect(filterAssigneeOptions(all, "board").map((row) => row.id)).toEqual(["b1"]);
    expect(filterAssigneeOptions(all, "ann").map((row) => row.id)).toEqual(["e1"]);
    expect(filterAssigneeOptions(all, "B001").map((row) => row.id)).toEqual(["b1"]);
    expect(filterAssigneeOptions(all, "").length).toBe(2);
    // The selected person stays listed so the select keeps its value.
    expect(filterAssigneeOptions(all, "ann", "b1").map((row) => row.id)).toEqual(["e1", "b1"]);
  });
});

describe("Board term state", () => {
  const live = (endDate: string | null) => ({ live: true, endDate });

  it("serving with an open or distant engagement, or none on file", () => {
    expect(
      boardTermState({ employmentStatus: "ACTIVE", terminationDate: null, engagement: live(null) }, TODAY),
    ).toEqual({ kind: "serving" });
    expect(
      boardTermState(
        { employmentStatus: "ACTIVE", terminationDate: null, engagement: live("2027-06-30") },
        TODAY,
      ),
    ).toEqual({ kind: "serving" });
    expect(
      boardTermState({ employmentStatus: "ACTIVE", terminationDate: null, engagement: null }, TODAY),
    ).toEqual({ kind: "serving" });
  });

  it("ending within 30 days, ended, or left", () => {
    expect(
      boardTermState(
        { employmentStatus: "ACTIVE", terminationDate: null, engagement: live("2026-12-31") },
        TODAY,
      ),
    ).toEqual({ kind: "ending", endsOn: "2026-12-31" });
    expect(
      boardTermState(
        { employmentStatus: "ACTIVE", terminationDate: null, engagement: live("2026-11-30") },
        TODAY,
      ),
    ).toEqual({ kind: "ended", endedOn: "2026-11-30" });
    expect(
      boardTermState(
        {
          employmentStatus: "ACTIVE",
          terminationDate: null,
          engagement: { live: false, endDate: "2026-10-31" },
        },
        TODAY,
      ),
    ).toEqual({ kind: "ended", endedOn: "2026-10-31" });
    expect(
      boardTermState(
        { employmentStatus: "TERMINATED", terminationDate: "2026-11-15", engagement: live(null) },
        TODAY,
      ),
    ).toEqual({ kind: "left", leftOn: "2026-11-15" });
  });

  it("flag labels", () => {
    expect(boardTermFlagLabel({ kind: "serving" })).toBeNull();
    expect(boardTermFlagLabel({ kind: "ending", endsOn: "2026-12-31" })).toBe(
      "Board term ends 2026-12-31",
    );
    expect(boardTermFlagLabel({ kind: "ended", endedOn: null })).toBe("Board term ended");
    expect(boardTermFlagLabel({ kind: "left", leftOn: "2026-11-15" })).toBe(
      "Board member left 2026-11-15",
    );
  });
});
