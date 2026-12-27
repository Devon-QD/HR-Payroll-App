import { describe, expect, it } from "vitest";

import { cannotDecideChange, changeStatusText, checkLines, lineAtEndOf, plannedBy, withLines } from "./change-set";
import { makeOrg } from "./fixture";

const line = (positionId: string, reportsToPositionId: string | null, from: string | null) => ({ positionId, reportsToPositionId, from });

describe("checking planned lines together", () => {
  it("accepts a plain move and leaves the structure it was given alone", () => {
    const org = makeOrg();
    expect(checkLines(org, [line("ao1", "fin", "sup")])).toEqual([]);
    expect(withLines(org, [line("ao1", "fin", "sup")]).positions.get("ao1")!.reportsToPositionId).toBe("fin");
    expect(org.positions.get("ao1")!.reportsToPositionId).toBe("sup");
  });
  it("allows two moves that only work side by side", () => {
    // sup goes above fin, and fin moves under sup: alone, the second is a circle.
    const org = makeOrg();
    expect(checkLines(org, [line("fin", "sup", "gm")])[0]!.text).toContain("circle");
    expect(checkLines(org, [line("sup", "gm", "fin"), line("fin", "sup", "gm")])).toEqual([]);
  });
  it("refuses a circle that only appears when both are made", () => {
    const org = makeOrg();
    expect(checkLines(org, [line("adm", "fin", "gm")])).toEqual([]);
    expect(checkLines(org, [line("fin", "adm", "gm")])).toEqual([]);
    expect(checkLines(org, [line("adm", "fin", "gm"), line("fin", "adm", "gm")])).toHaveLength(2);
  });
  it("refuses positions that are gone or not in use", () => {
    const org = makeOrg((o) => { o.positions.get("adm")!.isActive = false; });
    expect(checkLines(org, [line("ao1", "adm", "sup")])[0]!.text).toContain("not in use");
    expect(checkLines(org, [line("adm", "fin", "gm")])[0]!.text).toContain("not in use");
    expect(checkLines(org, [line("gone", "fin", null)])[0]!.text).toContain("no longer exists");
    expect(checkLines(org, [line("ao1", "gone", "sup")])[0]!.text).toContain("no longer exists");
  });
  it("stops when the line has moved on, but not when someone already made the same change", () => {
    const org = makeOrg();
    expect(checkLines(org, [line("ao1", "adm", "gm")])[0]!.text).toContain("has changed since");
    expect(checkLines(org, [line("ao1", "sup", "fin")])).toEqual([]);
  });
});

describe("lines on another day", () => {
  it("lays agreed changes over today's in the order of their days, up to that day", () => {
    const sets = [{ effectiveOn: "2027-02-01", lines: [{ positionId: "ao1", reportsToPositionId: "adm" }] }, { effectiveOn: "2027-01-01", lines: [{ positionId: "ao1", reportsToPositionId: "fin" }] }];
    const on = (day: string) => plannedBy(makeOrg(), sets, day).positions.get("ao1")!.reportsToPositionId;
    expect([on("2026-12-31"), on("2027-01-01"), on("2027-02-01")]).toEqual(["sup", "fin", "adm"]);
  });
  it("finds the line that held at the end of a day gone by", () => {
    const replaced = [{ on: "2027-03-01", at: 3, reportsToPositionId: null }, { on: "2027-01-10", at: 1, reportsToPositionId: "a" }, { on: "2027-01-10", at: 2, reportsToPositionId: "b" }];
    expect(lineAtEndOf("2027-01-09", replaced)).toBe("a");
    // Two changes on one day: the day ends on the last of them.
    expect(lineAtEndOf("2027-01-10", replaced)).toBeNull();
    expect(lineAtEndOf("2027-03-01", replaced)).toBeUndefined();
  });
});

describe("who may approve", () => {
  const set = { createdByUserId: "a", positionIds: ["p1"] };
  it("keeps out the person who prepared it and anyone it moves, while someone else can", () => {
    expect(cannotDecideChange({ userId: "a", positionIds: [] }, set, true)).toContain("You prepared this");
    expect(cannotDecideChange({ userId: "b", positionIds: ["p1"] }, set, true)).toContain("your own position");
    expect(cannotDecideChange({ userId: "b", positionIds: ["p2"] }, set, true)).toBeNull();
    expect(cannotDecideChange({ userId: "a", positionIds: [] }, set, false)).toBeNull();
  });
  it("says where it stands", () => {
    const at = (status: string, problem: string | null = null) => changeStatusText({ status, problem, effectiveOn: "2027-01-10" }, "2027-01-01");
    expect([at("DRAFT"), at("SUBMITTED"), at("SCHEDULED"), at("SCHEDULED", "x"), at("APPLIED")]).toEqual(["Draft", "Waiting for approval", "Scheduled", "Could not take effect", "In effect"]);
  });
});
