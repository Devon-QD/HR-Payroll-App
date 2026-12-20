import { describe, expect, it } from "vitest";

import { checkDecisionPeriods, decisionFacts, isWithinPolicy, replacePeriods, undecidedStretches } from "./sick-decision-rules";

const ranges = [{ requestId: "r1", from: "2027-03-15", to: "2027-03-26" }];
const classes = new Set(["full", "half"]);

describe("checkDecisionPeriods", () => {
  it("accepts periods inside the extended days", () => {
    expect(checkDecisionPeriods([{ from: "2027-03-15", to: "2027-03-17", payClassId: "full", stageNumber: 1 }, { from: "2027-03-18", to: "2027-03-26", payClassId: "half", stageNumber: 2 }], ranges, classes)).toBeNull();
  });
  it("refuses days outside the extended days, overlaps, reversed dates and unknown classes", () => {
    expect(checkDecisionPeriods([], ranges, classes)).toMatch(/at least one/);
    expect(checkDecisionPeriods([{ from: "2027-03-14", to: "2027-03-17", payClassId: "full", stageNumber: 1 }], ranges, classes)).toMatch(/not extended/);
    expect(checkDecisionPeriods([{ from: "2027-03-15", to: "2027-03-18", payClassId: "full", stageNumber: 1 }, { from: "2027-03-18", to: "2027-03-20", payClassId: "half", stageNumber: 2 }], ranges, classes)).toMatch(/same days/);
    expect(checkDecisionPeriods([{ from: "2027-03-18", to: "2027-03-15", payClassId: "full", stageNumber: 1 }], ranges, classes)).toMatch(/ends before/);
    expect(checkDecisionPeriods([{ from: "2027-03-15", to: "2027-03-16", payClassId: "none", stageNumber: null }], ranges, classes)).toMatch(/pay class/);
    expect(checkDecisionPeriods([{ from: "2027-02-30", to: "2027-03-16", payClassId: "full", stageNumber: null }], ranges, classes)).not.toBeNull();
  });
});

describe("isWithinPolicy", () => {
  const proposed = [{ from: "2027-03-15", to: "2027-03-17", payClassId: "full", stageNumber: 1 }, { from: "2027-03-18", to: "2027-03-20", payClassId: "half", stageNumber: 2 }];
  it("is within when every proposed day keeps its class", () => {
    expect(isWithinPolicy([{ from: "2027-03-15", to: "2027-03-17", payClassId: "full", stageNumber: 1 }], proposed)).toBe(true);
  });
  it("days past the last stage may take any class", () => {
    expect(isWithinPolicy([{ from: "2027-03-21", to: "2027-03-26", payClassId: "full", stageNumber: null }], proposed)).toBe(true);
  });
  it("a different class on a proposed day is an exception", () => {
    expect(isWithinPolicy([{ from: "2027-03-17", to: "2027-03-19", payClassId: "full", stageNumber: 1 }], proposed)).toBe(false);
  });
});

describe("replacePeriods", () => {
  it("replaces touched periods and keeps the parts outside the new decision", () => {
    const existing = [{ id: "a", from: "2027-03-15", to: "2027-03-26", payClassId: "half", stageNumber: 2 }, { id: "b", from: "2027-04-01", to: "2027-04-05", payClassId: "half", stageNumber: 2 }];
    const out = replacePeriods(existing, [{ from: "2027-03-18", to: "2027-03-20", payClassId: "full", stageNumber: null }]);
    expect(out.replaceIds).toEqual(["a"]);
    expect(out.remainders).toEqual([
      { from: "2027-03-15", to: "2027-03-17", payClassId: "half", stageNumber: 2 },
      { from: "2027-03-21", to: "2027-03-26", payClassId: "half", stageNumber: 2 },
    ]);
  });
  it("a period covered whole leaves nothing behind", () => {
    const out = replacePeriods([{ id: "a", from: "2027-03-15", to: "2027-03-17", payClassId: "half", stageNumber: 2 }], [{ from: "2027-03-14", to: "2027-03-20", payClassId: "full", stageNumber: null }]);
    expect(out).toEqual({ replaceIds: ["a"], remainders: [] });
  });
});

describe("undecidedStretches and facts", () => {
  it("lists what no decision covers", () => {
    expect(undecidedStretches(ranges, [{ from: "2027-03-17", to: "2027-03-20" }])).toEqual([{ from: "2027-03-15", to: "2027-03-16" }, { from: "2027-03-21", to: "2027-03-26" }]);
    expect(undecidedStretches(ranges, [])).toEqual([{ from: "2027-03-15", to: "2027-03-26" }]);
  });
  it("gives the lowest pay % and the days", () => {
    const pct = (id: string) => (id === "full" ? 100 : 50);
    expect(decisionFacts([{ from: "2027-03-15", to: "2027-03-17", payClassId: "full", stageNumber: 1 }, { from: "2027-03-18", to: "2027-03-26", payClassId: "half", stageNumber: 2 }], pct, { exception: false })).toEqual({ payPercent: 50, days: 12, isException: false, leaveCategory: "SICK" });
  });
});
