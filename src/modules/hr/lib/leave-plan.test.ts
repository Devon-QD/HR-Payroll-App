import { describe, expect, it } from "vitest";

import { dragPlanRange, extendPlanRange, inPlanRange, planCover } from "@/src/modules/hr/lib/leave-plan";

describe("plan range", () => {
  it("starts on the first click and ends on the next, either way round", () => {
    const first = extendPlanRange(null, "2026-12-21", false);
    expect(first).toEqual({ start: "2026-12-21", end: "2026-12-21" });
    expect(extendPlanRange(first, "2026-12-24", true)).toEqual({ start: "2026-12-21", end: "2026-12-24" });
    expect(extendPlanRange(first, "2026-12-17", true)).toEqual({ start: "2026-12-17", end: "2026-12-21" });
    // A click after a finished range starts again.
    expect(extendPlanRange({ start: "2026-12-21", end: "2026-12-24" }, "2027-01-04", false)).toEqual({
      start: "2027-01-04",
      end: "2027-01-04",
    });
  });

  it("drags in both directions and knows what is inside", () => {
    expect(dragPlanRange("2026-12-24", "2026-12-21")).toEqual({ start: "2026-12-21", end: "2026-12-24" });
    expect(inPlanRange({ start: "2026-12-21", end: "2026-12-24" }, "2026-12-24")).toBe(true);
    expect(inPlanRange({ start: "2026-12-21", end: "2026-12-24" }, "2026-12-25")).toBe(false);
    expect(inPlanRange(null, "2026-12-25")).toBe(false);
  });
});

describe("planCover", () => {
  const team = {
    id: "dept-a",
    name: "Front desk",
    minimumOnDuty: 2,
    members: [
      { id: "me", name: "Me" },
      { id: "ann", name: "Ann" },
      { id: "bob", name: "Bob" },
      { id: "cat", name: "Cat" },
    ],
  };
  const holidays = new Set(["2026-12-25"]);

  it("counts the planned person as away and flags working days below or at the minimum", () => {
    const cover = planCover({
      employeeId: "me",
      // Mon 21 to Fri 25 Dec; the 25th is a holiday.
      range: { start: "2026-12-21", end: "2026-12-25" },
      teams: [team],
      entries: [
        { employeeId: "ann", employeeName: "Ann", status: "APPROVED", startDate: "2026-12-22", endDate: "2026-12-23" },
        { employeeId: "bob", employeeName: "Bob", status: "APPROVED", startDate: "2026-12-23", endDate: "2026-12-23" },
        { employeeId: "cat", employeeName: "Cat", status: "PENDING_APPROVAL", startDate: "2026-12-24", endDate: "2026-12-31" },
      ],
      holidays,
    });
    expect(cover.team?.name).toBe("Front desk");
    expect(cover.below.map((d) => d.day)).toEqual(["2026-12-23"]);
    expect(cover.atMinimum.map((d) => d.day)).toEqual(["2026-12-22"]);
    expect(cover.alsoOut).toEqual([
      { employeeId: "ann", name: "Ann", pending: false, from: "2026-12-22", to: "2026-12-23" },
      { employeeId: "bob", name: "Bob", pending: false, from: "2026-12-23", to: "2026-12-23" },
      { employeeId: "cat", name: "Cat", pending: true, from: "2026-12-24", to: "2026-12-25" },
    ]);
  });

  it("ignores the person's own leave and says nothing when they have no team on screen", () => {
    const own = planCover({
      employeeId: "me",
      range: { start: "2026-12-21", end: "2026-12-21" },
      teams: [team],
      entries: [{ employeeId: "me", employeeName: "Me", status: "APPROVED", startDate: "2026-12-21", endDate: "2026-12-21" }],
      holidays,
    });
    expect(own.alsoOut).toEqual([]);
    expect(own.below).toEqual([]);
    expect(planCover({ employeeId: "zed", range: { start: "2026-12-21", end: "2026-12-21" }, teams: [team], entries: [], holidays }).team).toBeNull();
  });
});
