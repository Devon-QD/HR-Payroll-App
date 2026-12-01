/**
 * NIS 2026 / 2027 release checks against the official NIBTT schedules
 * (see nibtt-official-schedules.fixture.ts for sources and checksums).
 */
import { describe, expect, it } from "vitest";

import { countMondaysInMonth, countMondaysInRange } from "./contribution-weeks";
import { NIBTT_SCHEDULES } from "./nibtt-official-schedules.fixture";
import { computeNisClassZContribution } from "./nis-class-z";
import {
  TT_NIS_CLASS_Z_2026_EFFECTIVE_FROM,
  TT_NIS_CLASS_Z_2026_RATES,
  TT_NIS_CLASS_Z_2027_EFFECTIVE_FROM,
  TT_NIS_CLASS_Z_2027_RATES,
} from "./nis-class-z-seed-data";
import { computeNisContribution, NIS_CLASS_I_MONTHLY_MIN } from "./nis-contribution";
import {
  TT_NIS_2026_CLASSES,
  TT_NIS_2026_EFFECTIVE_FROM,
  TT_NIS_2027_CLASSES,
  TT_NIS_2027_EFFECTIVE_FROM,
} from "./nis-seed-data";
import { statutoryScheduleCoversAsOf } from "./statutory-as-of";
import { findStatutoryChangesSplittingPeriod } from "./statutory-period-boundaries";

const SEEDS = {
  "2026": {
    effectiveFrom: TT_NIS_2026_EFFECTIVE_FROM,
    classes: TT_NIS_2026_CLASSES,
    classZFrom: TT_NIS_CLASS_Z_2026_EFFECTIVE_FROM,
    classZ: TT_NIS_CLASS_Z_2026_RATES,
  },
  "2027": {
    effectiveFrom: TT_NIS_2027_EFFECTIVE_FROM,
    classes: TT_NIS_2027_CLASSES,
    classZFrom: TT_NIS_CLASS_Z_2027_EFFECTIVE_FROM,
    classZ: TT_NIS_CLASS_Z_2027_RATES,
  },
} as const;

const cents = (value: number) => Math.round(value * 100);

describe.each(["2026", "2027"] as const)("NIBTT %s schedule", (year) => {
  const official = NIBTT_SCHEDULES[year];
  const seed = SEEDS[year];

  it("is internally consistent (sixteen classes, EE + ER = total, rate)", () => {
    expect(official.employed).toHaveLength(16);
    expect(official.voluntary).toHaveLength(16);
    for (const row of official.employed) {
      expect(cents(row.employeeWeekly + row.employerWeekly)).toBe(cents(row.totalWeekly));
      expect(row.employerWeekly).toBeCloseTo(row.employeeWeekly * 2, 2);
      // Employee share is one third of the rate on assumed average weekly
      // earnings, rounded to the nearest 10 cents; the employer pays double.
      const employeeShare = (row.assumedWeekly * official.ratePercent) / 100 / 3;
      expect(Math.abs(row.employeeWeekly - employeeShare)).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(cents(row.employeeWeekly) % 10).toBe(0);
    }
  });

  it("seeded effective dates match the official schedule", () => {
    expect(seed.effectiveFrom).toBe(official.effectiveFrom);
    expect(seed.classZFrom).toBe(official.effectiveFrom);
    // NIBTT changes rates on a Monday, never on 1 January.
    expect(new Date(`${official.effectiveFrom}T12:00:00Z`).getUTCDay()).toBe(1);
  });

  it("seeded employed classes match every official row exactly", () => {
    expect(seed.classes).toHaveLength(16);
    seed.classes.forEach((row, index) => {
      const ref = official.employed[index];
      expect(row.classCode).toBe(ref.classCode);
      expect(row.monthlyMin).toBe(ref.monthlyMin);
      expect(row.monthlyMax).toBe(ref.monthlyMax);
      expect(cents(row.employeeWeeklyAmount)).toBe(cents(ref.employeeWeekly));
      expect(cents(row.employerWeeklyAmount)).toBe(cents(ref.employerWeekly));
    });
  });

  it("seeded Class Z (employer-only) rates match every official row exactly", () => {
    expect(seed.classZ).toHaveLength(16);
    seed.classZ.forEach((row, index) => {
      const ref = official.employed[index];
      expect(row.monthlyMin).toBe(ref.monthlyMin);
      expect(row.monthlyMax).toBe(ref.monthlyMax);
      expect(cents(row.employerWeeklyAmount)).toBe(cents(ref.classZWeekly));
    });
  });

  it("voluntary schedule is reference only and never equals an employee deduction", () => {
    official.voluntary.forEach((row, index) => {
      const employed = official.employed[index];
      // Voluntary contributors pay the full total; employees pay a third of it.
      expect(cents(row.weekly)).toBe(cents(employed.totalWeekly));
      expect(cents(row.weekly)).not.toBe(cents(employed.employeeWeekly));
      expect(cents(row.quarterly)).toBe(cents(row.monthly * 3));
    });
  });

  it("classifies every band boundary by monthly earnings", () => {
    const below = computeNisContribution({
      monthlySalary: NIS_CLASS_I_MONTHLY_MIN - 0.01,
      classes: [...seed.classes],
      weeksInPeriod: 4,
    });
    expect(below.belowMinimum).toBe(true);
    expect(below.employeeMonthly).toBe(0);
    expect(below.employerMonthly).toBe(0);

    for (const ref of official.employed) {
      const atMin = computeNisContribution({
        monthlySalary: ref.monthlyMin,
        classes: [...seed.classes],
        weeksInPeriod: 4,
      });
      expect(atMin.classCode).toBe(ref.classCode);
      expect(atMin.employeeWeekly).toBe(ref.employeeWeekly);

      if (ref.monthlyMax != null) {
        const atMax = computeNisContribution({
          monthlySalary: ref.monthlyMax,
          classes: [...seed.classes],
          weeksInPeriod: 4,
        });
        expect(atMax.classCode).toBe(ref.classCode);
      }
    }

    const top = computeNisContribution({
      monthlySalary: 250_000,
      classes: [...seed.classes],
      weeksInPeriod: 4,
    });
    expect(top.classCode).toBe("XVI");
  });

  it("charges weekly amounts per Monday: four- and five-week months", () => {
    const xvi = official.employed[15];
    const four = computeNisContribution({
      monthlySalary: 20_000,
      classes: [...seed.classes],
      weeksInPeriod: 4,
    });
    const five = computeNisContribution({
      monthlySalary: 20_000,
      classes: [...seed.classes],
      weeksInPeriod: 5,
    });
    expect(cents(four.employeeMonthly)).toBe(cents(xvi.employeeWeekly * 4));
    expect(cents(five.employeeMonthly)).toBe(cents(xvi.employeeWeekly * 5));
    expect(cents(five.employerMonthly)).toBe(cents(xvi.employerWeekly * 5));

    const classZ = computeNisClassZContribution({
      monthlySalary: 20_000,
      rates: [...seed.classZ],
      weeksInPeriod: 5,
    });
    expect(cents(classZ.employerMonthly)).toBe(cents(xvi.classZWeekly * 5));
  });
});

describe("2026 → 2027 transition", () => {
  const schedules = [
    { effectiveFrom: TT_NIS_2026_EFFECTIVE_FROM, effectiveTo: null, isActive: true },
    { effectiveFrom: TT_NIS_2027_EFFECTIVE_FROM, effectiveTo: null, isActive: true },
  ];
  // Mirrors getNisClassesAsOf: the latest active schedule covering the date wins.
  const scheduleFor = (asOf: string) =>
    schedules
      .filter((s) => statutoryScheduleCoversAsOf({ ...s, asOf }))
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]?.effectiveFrom;

  it("selects 2026 rates up to 3 Jan 2027 and 2027 rates from 4 Jan 2027", () => {
    expect(scheduleFor("2026-12-31")).toBe("2026-01-05");
    expect(scheduleFor("2027-01-01")).toBe("2026-01-05");
    expect(scheduleFor("2027-01-03")).toBe("2026-01-05");
    expect(scheduleFor("2027-01-04")).toBe("2027-01-04");
    expect(scheduleFor("2027-01-31")).toBe("2027-01-04");
  });

  it("monthly periods around the change hold whole weeks of one schedule", () => {
    expect(countMondaysInMonth(2026, 12)).toBe(4); // 7, 14, 21, 28 Dec
    expect(countMondaysInMonth(2027, 1)).toBe(4); // 4, 11, 18, 25 Jan
    expect(countMondaysInMonth(2027, 3)).toBe(5); // five-week month
    // 1–3 Jan 2027 holds no Monday, so a January period is all 2027 weeks.
    expect(countMondaysInRange(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-03T00:00:00Z"))).toBe(0);
    const dates = [TT_NIS_2026_EFFECTIVE_FROM, TT_NIS_2027_EFFECTIVE_FROM];
    expect(findStatutoryChangesSplittingPeriod("2026-12-01", "2026-12-31", dates)).toEqual([]);
    expect(findStatutoryChangesSplittingPeriod("2027-01-01", "2027-01-31", dates)).toEqual([]);
    expect(findStatutoryChangesSplittingPeriod("2026-01-01", "2026-01-31", dates)).toEqual([]);
  });

  it("blocks weekly or fortnightly periods that straddle the change", () => {
    const dates = [TT_NIS_2026_EFFECTIVE_FROM, TT_NIS_2027_EFFECTIVE_FROM];
    // Fortnight 28 Dec – 10 Jan: the 28 Dec week belongs to 2026.
    expect(findStatutoryChangesSplittingPeriod("2026-12-28", "2027-01-10", dates)).toEqual([
      "2027-01-04",
    ]);
    // Period starting on the change date is fine.
    expect(findStatutoryChangesSplittingPeriod("2027-01-04", "2027-01-17", dates)).toEqual([]);
    // Period ending the day before is fine.
    expect(findStatutoryChangesSplittingPeriod("2026-12-21", "2027-01-03", dates)).toEqual([]);
    // Accepts Date values as stored by Prisma (@db.Date at UTC midnight).
    expect(
      findStatutoryChangesSplittingPeriod(
        new Date("2026-12-28T00:00:00.000Z"),
        new Date("2027-01-10T00:00:00.000Z"),
        dates,
      ),
    ).toEqual(["2027-01-04"]);
  });
});
