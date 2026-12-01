/**
 * The NIS "below Class I" floor is derived from the effective schedule's
 * lowest band (employed classes and Class Z), not a hard-wired constant.
 */
import { describe, expect, it } from "vitest";

import { NIBTT_SCHEDULES } from "./nibtt-official-schedules.fixture";
import {
  computeNisClassZContribution,
  resolveNisClassZRate,
  validateNisClassZRateSchedule,
} from "./nis-class-z";
import {
  TT_NIS_CLASS_Z_2026_RATES,
  TT_NIS_CLASS_Z_2027_RATES,
} from "./nis-class-z-seed-data";
import {
  computeEmployeeNisStatutory,
  computeNisContribution,
  resolveNisClass,
  resolveNisScheduleFloor,
} from "./nis-contribution";
import { TT_NIS_2026_CLASSES, TT_NIS_2027_CLASSES } from "./nis-seed-data";

/** Value of the constant this derivation replaced; current schedules must agree. */
const LEGACY_HARD_WIRED_FLOOR = 867;

describe("resolveNisScheduleFloor", () => {
  it("is the lowest band minimum regardless of order", () => {
    expect(
      resolveNisScheduleFloor([
        { monthlyMin: 2000 },
        { monthlyMin: 900 },
        { monthlyMin: 1500 },
      ]),
    ).toBe(900);
  });

  it("is null for an empty schedule", () => {
    expect(resolveNisScheduleFloor([])).toBeNull();
  });

  it("matches the legacy constant for every seeded and official schedule", () => {
    for (const schedule of [
      TT_NIS_2026_CLASSES,
      TT_NIS_2027_CLASSES,
      TT_NIS_CLASS_Z_2026_RATES,
      TT_NIS_CLASS_Z_2027_RATES,
    ]) {
      expect(resolveNisScheduleFloor(schedule)).toBe(LEGACY_HARD_WIRED_FLOOR);
    }
    for (const year of Object.keys(NIBTT_SCHEDULES) as Array<
      keyof typeof NIBTT_SCHEDULES
    >) {
      expect(resolveNisScheduleFloor(NIBTT_SCHEDULES[year].employed)).toBe(
        LEGACY_HARD_WIRED_FLOOR,
      );
    }
  });
});

describe.each([
  ["2026", TT_NIS_2026_CLASSES, TT_NIS_CLASS_Z_2026_RATES],
  ["2027", TT_NIS_2027_CLASSES, TT_NIS_CLASS_Z_2027_RATES],
] as const)("derived floor boundaries — %s schedule", (_year, classes, zRates) => {
  const floor = resolveNisScheduleFloor(classes)!;

  it("employed: one cent below the floor is not insurable, the floor is Class I", () => {
    expect(resolveNisClass(floor - 0.01, [...classes])).toBeNull();
    expect(resolveNisClass(floor, [...classes])?.classCode).toBe("I");
    const below = computeNisContribution({
      monthlySalary: floor - 0.01,
      classes: [...classes],
      weeksInPeriod: 5,
    });
    expect(below.belowMinimum).toBe(true);
    expect(below.totalMonthly).toBe(0);
    const at = computeNisContribution({
      monthlySalary: floor,
      classes: [...classes],
      weeksInPeriod: 5,
    });
    expect(at.belowMinimum).toBe(false);
    expect(at.employeeMonthly).toBeGreaterThan(0);
  });

  it("Class Z: one cent below the floor is not covered, the floor is the first band", () => {
    expect(resolveNisClassZRate(floor - 0.01, [...zRates])).toBeNull();
    expect(resolveNisClassZRate(floor, [...zRates])?.monthlyMin).toBe(floor);
    const below = computeNisClassZContribution({
      monthlySalary: floor - 0.01,
      rates: [...zRates],
      weeksInPeriod: 4,
    });
    expect(below.belowMinimum).toBe(true);
    expect(below.employerMonthly).toBe(0);
  });

  it("age-aware path honours the floor for normal and Class Z employees", () => {
    const asOf = new Date("2027-03-31T00:00:00Z");
    const normal = computeEmployeeNisStatutory({
      monthlySalary: floor - 0.01,
      classes: [...classes],
      classZRates: [...zRates],
      weeksInPeriod: 4,
      dateOfBirth: "1990-01-01",
      asOf,
    });
    expect(normal.belowMinimum).toBe(true);
    expect(normal.totalMonthly).toBe(0);
    const classZ = computeEmployeeNisStatutory({
      monthlySalary: floor - 0.01,
      classes: [...classes],
      classZRates: [...zRates],
      weeksInPeriod: 4,
      dateOfBirth: "1950-01-01",
      receivingNisRetirementBenefit: true,
      asOf,
    });
    expect(classZ.category).toBe("CLASS_Z");
    expect(classZ.belowMinimum).toBe(true);
    expect(classZ.totalMonthly).toBe(0);
  });
});

describe("a schedule that moves the floor", () => {
  const moved = TT_NIS_2027_CLASSES.map((row, index) =>
    index === 0 ? { ...row, monthlyMin: 1000 } : row,
  );
  const movedZ = TT_NIS_CLASS_Z_2027_RATES.map((row, index) =>
    index === 0 ? { ...row, monthlyMin: 1000 } : row,
  );

  it("follows the schedule instead of the old constant", () => {
    expect(resolveNisClass(999.99, moved)).toBeNull();
    expect(resolveNisClass(1000, moved)?.classCode).toBe("I");
    expect(resolveNisClassZRate(999.99, movedZ)).toBeNull();
    expect(resolveNisClassZRate(1000, movedZ)?.monthlyMin).toBe(1000);
  });

  it("a lower floor makes earnings below 867 insurable", () => {
    const lower = TT_NIS_2027_CLASSES.map((row, index) =>
      index === 0 ? { ...row, monthlyMin: 700 } : row,
    );
    expect(resolveNisClass(750, lower)?.classCode).toBe("I");
    expect(resolveNisClass(699.99, lower)).toBeNull();
  });

  it("empty schedules never resolve a band", () => {
    expect(resolveNisClass(5000, [])).toBeNull();
    expect(resolveNisClassZRate(5000, [])).toBeNull();
  });

  it("Class Z validation accepts any first-band floor and still checks continuity", () => {
    expect(validateNisClassZRateSchedule(movedZ)).toEqual([]);
    const gap = movedZ.map((row, index) =>
      index === 1 ? { ...row, monthlyMin: row.monthlyMin + 5 } : row,
    );
    expect(validateNisClassZRateSchedule(gap).length).toBeGreaterThan(0);
  });
});
