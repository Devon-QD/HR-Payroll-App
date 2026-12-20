import { describe, expect, it } from "vitest";

import {
  balanceDaysOf,
  continuesSickCase,
  cumulativeWindowStart,
  meetsMinimumService,
  planSickStages,
  sickCaseNumber,
  splitSickDays,
} from "@/src/modules/hr/lib/sick-case";

const days = (...dates: string[]) => dates.map((leaveDate) => ({ leaveDate, quantity: 1 }));
// Mon 2027-03-01 … Fri 2027-03-05, Mon 2027-03-08 … Fri 2027-03-12
const twoWeeks = days("2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11", "2027-03-12");

describe("splitting a sick request", () => {
  it("keeps everything ordinary when it fits", () => {
    expect(splitSickDays(days("2027-03-01", "2027-03-02"), 5)).toEqual({ ordinaryQuantity: 2, extendedQuantity: 0, extendedFrom: null, portions: ["ORDINARY", "ORDINARY"] });
  });

  it("makes the days past the balance extended, from the first that doesn't fit", () => {
    const split = splitSickDays(twoWeeks, 3);
    expect(split.ordinaryQuantity).toBe(3);
    expect(split.extendedQuantity).toBe(7);
    expect(split.extendedFrom).toBe("2027-03-04");
    expect(split.portions.slice(0, 4)).toEqual(["ORDINARY", "ORDINARY", "ORDINARY", "EXTENDED"]);
  });

  it("leaves a part day in the balance and handles no balance", () => {
    expect(splitSickDays(days("2027-03-01", "2027-03-02"), 1.5).ordinaryQuantity).toBe(1);
    expect(splitSickDays(days("2027-03-01"), 0).extendedFrom).toBe("2027-03-01");
    expect(splitSickDays(days("2027-03-01"), -2).extendedQuantity).toBe(1);
  });

  it("works out the order from the dates, not the list", () => {
    const split = splitSickDays(days("2027-03-02", "2027-03-01"), 1);
    expect(split.portions).toEqual(["EXTENDED", "ORDINARY"]);
  });
});

describe("proposed stages", () => {
  const full = { payClassId: "full", dayBasis: "WORKING" as const, unit: "DAYS" as const };

  it("fills working-day stages in order", () => {
    const plan = planSickStages({ stages: [{ ...full, length: 3 }, { ...full, length: 10, payClassId: "half" }], before: [], days: twoWeeks.slice(0, 5) });
    expect(plan.parts).toEqual([
      { stageIndex: 0, from: "2027-03-01", to: "2027-03-03", days: 3, payClassId: "full" },
      { stageIndex: 1, from: "2027-03-04", to: "2027-03-05", days: 2, payClassId: "half" },
    ]);
    expect(plan.firstStageIndex).toBe(0);
    expect(plan.pastLastStage).toBe(0);
  });

  it("counts days already used in the case first", () => {
    const plan = planSickStages({ stages: [{ ...full, length: 3 }, { ...full, length: 3, payClassId: "half" }], before: days("2027-02-22", "2027-02-23"), days: twoWeeks.slice(0, 3) });
    expect(plan.parts.map((part) => [part.stageIndex, part.days])).toEqual([[0, 1], [1, 2]]);
    expect(plan.firstStageIndex).toBe(0);
  });

  it("counts weekends inside the absence for calendar stages", () => {
    // One week = 7 calendar days: Mon–Fri uses 5, Mon after the weekend uses 3 → second stage.
    const plan = planSickStages({ stages: [{ payClassId: "full", dayBasis: "CALENDAR", unit: "WEEKS", length: 1 }, { ...full, length: 30, payClassId: "half" }], before: [], days: twoWeeks.slice(0, 6) });
    expect(plan.parts.map((part) => [part.stageIndex, part.days])).toEqual([[0, 5], [1, 1]]);
  });

  it("reports days past the last stage", () => {
    const plan = planSickStages({ stages: [{ ...full, length: 2 }], before: [], days: twoWeeks.slice(0, 4) });
    expect(plan.pastLastStage).toBe(2);
    expect(planSickStages({ stages: [{ ...full, length: 2 }], before: days("2027-02-01", "2027-02-02"), days: days("2027-03-01") }).firstStageIndex).toBeNull();
  });
});

describe("joining a case", () => {
  const gap = { days: 2, basis: "WORKING" as const };
  const holidays = new Set<string>();
  const caseRequests = [{ startDate: "2027-03-01", endDate: "2027-03-05" }];

  it("joins when it overlaps or starts within the gap", () => {
    expect(continuesSickCase({ caseRequests, startDate: "2027-03-08", endDate: "2027-03-09", gap, holidays })).toBe(true); // weekend only
    expect(continuesSickCase({ caseRequests, startDate: "2027-03-10", endDate: "2027-03-12", gap, holidays })).toBe(true); // 2 working days back
    expect(continuesSickCase({ caseRequests, startDate: "2027-03-11", endDate: "2027-03-12", gap, holidays })).toBe(false); // 3
    expect(continuesSickCase({ caseRequests, startDate: "2027-02-24", endDate: "2027-02-26", gap, holidays })).toBe(true); // just before
  });
});

describe("small helpers", () => {
  it("checks minimum service", () => {
    expect(meetsMinimumService("2026-01-31", "2026-07-30", 6)).toBe(false); // six months reached on Jul 31
    expect(meetsMinimumService("2026-01-31", "2026-07-31", 6)).toBe(true);
    expect(meetsMinimumService("2026-03-15", "2026-09-14", 6)).toBe(false);
    expect(meetsMinimumService("2026-03-15", "2026-01-01", null)).toBe(true);
  });

  it("finds the window start, the balance part and the case number", () => {
    expect(cumulativeWindowStart("2027-03-31", 1)).toBe("2027-02-28");
    expect(balanceDaysOf({ requestedQuantity: 10, extendedQuantity: 7 })).toBe(3);
    expect(balanceDaysOf({ requestedQuantity: 4, extendedQuantity: null })).toBe(4);
    expect(sickCaseNumber(2027, 12)).toBe("SLC-2027-0012");
  });
});
