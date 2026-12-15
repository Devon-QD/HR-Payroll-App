import { describe, expect, it } from "vitest";

import { hourlyEquivalent, minimumWageOn, normalizeMinimumWageRates, TT_MINIMUM_WAGE_DEFAULT } from "@/src/modules/payroll/lib/minimum-wage";
import { buildPayRunProblems, countProblems, problemSummary } from "@/src/modules/payroll/lib/pay-problems";

const empty = { runId: "run1", people: [], variance: [], leftOut: [], dutyOpen: [], minimumWage: [], bankChanges: [] };

describe("pay run problems", () => {
  it("puts what blocks first, then what to check, then notes", () => {
    const problems = buildPayRunProblems({
      ...empty,
      people: [{ employeeId: "e1", name: "Avery", blocking: ["NIS number missing."], warnings: ["No 2027 tax profile / TD1 on file."] }],
      minimumWage: [{ employeeId: "e3", name: "Casey", hourly: 15.38, minimum: 20.5, hoursPerWeek: 40 }],
    });
    expect(problems.map((problem) => problem.code)).toEqual(["NOT_READY", "NO_TD1", "MINIMUM_WAGE"]);
    expect(problems[1].fixLabel).toBe("Record the TD1");
    expect(problems[2].reason).toBe("Salary works out at 15.38 an hour (40 hours a week), below the minimum wage of 20.50.");
    expect(problemSummary(countProblems(problems))).toBe("1 to fix, 2 to check");
  });

  it("says nothing when there is nothing", () => {
    expect(problemSummary(countProblems(buildPayRunProblems(empty)))).toBeNull();
  });

  it("links a changed bank account to the run's payments", () => {
    const [problem] = buildPayRunProblems({
      ...empty,
      bankChanges: [{ employeeId: "e1", name: "Avery", changedOn: "16 Dec 2026", fileMadeOn: "15 Dec 2026", batchNumber: "ACH-0004" }],
    });
    expect(problem.fixHref).toBe("/payroll/runs/run1?tab=payments");
  });
});

describe("minimum wage", () => {
  it("uses the rate in force on the day", () => {
    expect(minimumWageOn(TT_MINIMUM_WAGE_DEFAULT, "2023-12-31")?.hourly).toBe(17.5);
    expect(minimumWageOn(TT_MINIMUM_WAGE_DEFAULT, "2024-01-01")?.hourly).toBe(20.5);
    expect(minimumWageOn(TT_MINIMUM_WAGE_DEFAULT, "2014-12-31")).toBeNull();
  });

  it("turns a monthly salary into an hourly amount", () => {
    expect(hourlyEquivalent(3553.33, 40)).toBeCloseTo(20.5, 2);
    expect(hourlyEquivalent(3000, 0)).toBe(0);
  });

  it("keeps only valid saved rates, one per day", () => {
    expect(
      normalizeMinimumWageRates([
        { from: "2024-01-01", hourly: "20.5" },
        { from: "bad", hourly: 1 },
        { from: "2025-01-01", hourly: -1 },
        { from: "2024-01-01", hourly: 21, source: " Order " },
      ]),
    ).toEqual([{ from: "2024-01-01", hourly: 21, source: "Order" }]);
  });
});

describe("minimum wage wording by pay basis", () => {
  it("names the rate the way the contract pays it", () => {
    const base = { runId: "r", people: [], variance: [], leftOut: [], dutyOpen: [], bankChanges: [] };
    const reasons = buildPayRunProblems({
      ...base,
      minimumWage: [
        { employeeId: "a", name: "Avery", hourly: 19, minimum: 20.5, hoursPerWeek: 40, basis: "HOURLY" },
        { employeeId: "b", name: "Blake", hourly: 18.75, minimum: 20.5, hoursPerWeek: 40, basis: "DAILY", hoursPerDay: 8 },
        { employeeId: "c", name: "Casey", hourly: 17, minimum: 20.5, hoursPerWeek: 40 },
      ],
    }).map((problem) => problem.reason);
    expect(reasons[0]).toMatch(/^Hourly rate of/);
    expect(reasons[1]).toMatch(/^Daily rate works out at .* \(8 hours a day\)/);
    expect(reasons[2]).toMatch(/^Salary works out at/);
  });
});
