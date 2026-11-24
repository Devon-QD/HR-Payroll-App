import { describe, expect, it } from "vitest";

import { computeNisByCoverageSegments } from "./nis-coverage-segments";
import { resolveNisClass } from "./nis-contribution";
import { TT_NIS_2026_CLASSES } from "./nis-seed-data";
import { prorateMoney } from "./payroll-period-adjustments";

describe("computeNisByCoverageSegments", () => {
  const asOf = new Date("2026-10-31T12:00:00.000Z");
  const periodStart = "2026-10-01";
  const periodEnd = "2026-10-31";
  const periodDays = 31;

  it("returns empty aggregate when there are no segments", () => {
    const result = computeNisByCoverageSegments({
      periodStart,
      periodEnd,
      segments: [],
      classes: TT_NIS_2026_CLASSES,
      asOf,
    });

    expect(result.segments).toEqual([]);
    expect(result.aggregate.weeksInPeriod).toBe(0);
    expect(result.aggregate.employeeMonthly).toBe(0);
    expect(result.mixedClasses).toBe(false);
  });

  it("matches a single full-month segment to ordinary month NIS", () => {
    const result = computeNisByCoverageSegments({
      periodStart: "2026-07-01",
      periodEnd: "2026-07-31",
      segments: [
        {
          startDate: "2026-07-01",
          endDate: "2026-07-31",
          taxableEarnings: 30_000,
        },
      ],
      classes: TT_NIS_2026_CLASSES,
      asOf: new Date("2026-07-31T12:00:00.000Z"),
    });

    expect(result.mixedClasses).toBe(false);
    expect(result.aggregate.classCode).toBe("XVI");
    expect(result.aggregate.weeksInPeriod).toBe(4);
    expect(result.aggregate.employeeWeekly).toBe(169.5);
    expect(result.aggregate.employeeMonthly).toBe(678);
    expect(result.aggregate.employerMonthly).toBe(1_356);
  });

  it("uses Hajaar-style per-segment earnings for class and weeks", () => {
    // 1–9 Oct @ 5150 + 19–31 Oct @ 6500. Mondays: 5 | gap 12 | 19, 26.
    const firstTaxable = prorateMoney(5150, 9 / periodDays);
    const secondTaxable = prorateMoney(6500, 13 / periodDays);
    const firstClass = resolveNisClass(firstTaxable, TT_NIS_2026_CLASSES);
    const secondClass = resolveNisClass(secondTaxable, TT_NIS_2026_CLASSES);

    const result = computeNisByCoverageSegments({
      periodStart,
      periodEnd,
      segments: [
        {
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          taxableEarnings: firstTaxable,
        },
        {
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          taxableEarnings: secondTaxable,
        },
      ],
      classes: TT_NIS_2026_CLASSES,
      asOf,
    });

    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]?.weeksInPeriod).toBe(1);
    expect(result.segments[1]?.weeksInPeriod).toBe(2);
    expect(result.aggregate.weeksInPeriod).toBe(3);

    expect(result.segments[0]?.contribution.classCode).toBe(
      firstClass?.classCode ?? null,
    );
    expect(result.segments[1]?.contribution.classCode).toBe(
      secondClass?.classCode ?? null,
    );
    expect(result.mixedClasses).toBe(
      firstClass?.classCode !== secondClass?.classCode,
    );

    const expectedEe = Math.round(
      ((firstClass?.employeeWeeklyAmount ?? 0) * 1 +
        (secondClass?.employeeWeeklyAmount ?? 0) * 2) *
        100,
    ) / 100;
    const expectedEr = Math.round(
      ((firstClass?.employerWeeklyAmount ?? 0) * 1 +
        (secondClass?.employerWeeklyAmount ?? 0) * 2) *
        100,
    ) / 100;

    expect(result.aggregate.employeeMonthly).toBe(expectedEe);
    expect(result.aggregate.employerMonthly).toBe(expectedEr);
    expect(result.aggregate.employeeMonthly).not.toBe(
      Math.round(55.4 * 3 * 100) / 100,
    );
  });

  it("uses Jaden-style gap (drop 19 Oct) with weeks 2 + 1", () => {
    const firstTaxable = prorateMoney(5150, 16 / periodDays);
    const secondTaxable = prorateMoney(6500, 6 / periodDays);

    const result = computeNisByCoverageSegments({
      periodStart,
      periodEnd,
      segments: [
        {
          startDate: "2026-10-01",
          endDate: "2026-10-16",
          taxableEarnings: firstTaxable,
        },
        {
          startDate: "2026-10-26",
          endDate: "2026-10-31",
          taxableEarnings: secondTaxable,
        },
      ],
      classes: TT_NIS_2026_CLASSES,
      asOf,
    });

    expect(result.segments[0]?.weeksInPeriod).toBe(2);
    expect(result.segments[1]?.weeksInPeriod).toBe(1);
    expect(result.aggregate.weeksInPeriod).toBe(3);

    const firstWeekly =
      result.segments[0]?.contribution.employeeWeekly ?? 0;
    const secondWeekly =
      result.segments[1]?.contribution.employeeWeekly ?? 0;
    expect(result.aggregate.employeeMonthly).toBe(
      Math.round((firstWeekly * 2 + secondWeekly * 1) * 100) / 100,
    );
  });

  it("weight-allocates extra taxable into segment lookups", () => {
    const result = computeNisByCoverageSegments({
      periodStart,
      periodEnd,
      segments: [
        {
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          taxableEarnings: 1000,
        },
        {
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          taxableEarnings: 3000,
        },
      ],
      extraTaxable: 400,
      classes: TT_NIS_2026_CLASSES,
      asOf,
    });

    expect(result.segments[0]?.lookupEarnings).toBe(1100);
    expect(result.segments[1]?.lookupEarnings).toBe(3300);
  });
});
