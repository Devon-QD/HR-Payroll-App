import { describe, expect, it } from "vitest";

import {
  computeNisContribution,
  NIS_WEEKS_PER_MONTH,
  resolveNisClass,
} from "./nis-contribution";
import { TT_NIS_2026_CLASSES, TT_NIS_2027_CLASSES } from "./nis-seed-data";
import { TT_NIS_CLASS_Z_2027_RATES } from "./nis-class-z-seed-data";

describe("resolveNisClass", () => {
  it("returns null below the Class I floor", () => {
    expect(resolveNisClass(866.99, TT_NIS_2026_CLASSES)).toBeNull();
    expect(resolveNisClass(0, TT_NIS_2026_CLASSES)).toBeNull();
  });

  it("resolves Class I at the minimum band", () => {
    const result = resolveNisClass(867, TT_NIS_2026_CLASSES);
    expect(result?.classCode).toBe("I");
  });

  it("resolves mid-band classes", () => {
    expect(resolveNisClass(1500, TT_NIS_2026_CLASSES)?.classCode).toBe("II");
    expect(resolveNisClass(5000, TT_NIS_2026_CLASSES)?.classCode).toBe("VII");
  });

  it("caps at Class XVI for high earners", () => {
    expect(resolveNisClass(30_000, TT_NIS_2026_CLASSES)?.classCode).toBe("XVI");
    expect(resolveNisClass(13600, TT_NIS_2026_CLASSES)?.classCode).toBe("XVI");
  });
});

describe("computeNisContribution", () => {
  it("returns zero contribution below Class I", () => {
    const result = computeNisContribution({
      monthlySalary: 500,
      classes: TT_NIS_2026_CLASSES,
      weeksInPeriod: 4,
    });

    expect(result).toMatchObject({
      classCode: null,
      employeeWeekly: 0,
      employerWeekly: 0,
      employeeMonthly: 0,
      employerMonthly: 0,
      totalMonthly: 0,
      weeksInPeriod: 4,
      belowMinimum: true,
      category: "NORMAL",
      classZEmployerMonthly: 0,
      eligibilityReason: "Earnings below Class I floor",
    });
  });

  it("computes Class XVI for TTD 30,000/month using 4 Mondays", () => {
    const result = computeNisContribution({
      monthlySalary: 30_000,
      classes: TT_NIS_2026_CLASSES,
      weeksInPeriod: 4,
    });

    expect(result.classCode).toBe("XVI");
    expect(result.belowMinimum).toBe(false);
    expect(result.weeksInPeriod).toBe(4);
    expect(result.employeeWeekly).toBe(169.5);
    expect(result.employerWeekly).toBe(339);
    expect(result.employeeMonthly).toBe(678);
    expect(result.employerMonthly).toBe(1_356);
    expect(result.totalMonthly).toBe(2_034);
  });

  it("computes Class XVI for TTD 30,000/month using 5 Mondays", () => {
    const result = computeNisContribution({
      monthlySalary: 30_000,
      classes: TT_NIS_2026_CLASSES,
      weeksInPeriod: 5,
    });

    expect(result.employeeMonthly).toBe(847.5);
    expect(result.employerMonthly).toBe(1_695);
    expect(result.totalMonthly).toBe(2_542.5);
    expect(result.weeksInPeriod).toBe(5);
  });

  it("computes Class I employee and employer amounts for 4 weeks", () => {
    const result = computeNisContribution({
      monthlySalary: 1000,
      classes: TT_NIS_2026_CLASSES,
      weeksInPeriod: 4,
    });

    expect(result.classCode).toBe("I");
    expect(result.employeeMonthly).toBe(
      Math.round(14.6 * 4 * 100) / 100,
    );
    expect(result.employerMonthly).toBe(
      Math.round(29.2 * 4 * 100) / 100,
    );
  });

  it("falls back to legacy 13/3 average when weeks omitted", () => {
    const result = computeNisContribution({
      monthlySalary: 30_000,
      classes: TT_NIS_2026_CLASSES,
    });

    expect(result.employeeMonthly).toBe(
      Math.round(169.5 * NIS_WEEKS_PER_MONTH * 100) / 100,
    );
  });
});

describe("official 2027 NIS employed schedule (19.2%)", () => {
  it("keeps the same Class I–XVI monthly bands as 2026", () => {
    expect(TT_NIS_2027_CLASSES).toHaveLength(16);
    for (let index = 0; index < TT_NIS_2026_CLASSES.length; index += 1) {
      expect(TT_NIS_2027_CLASSES[index]?.classCode).toBe(
        TT_NIS_2026_CLASSES[index]?.classCode,
      );
      expect(TT_NIS_2027_CLASSES[index]?.monthlyMin).toBe(
        TT_NIS_2026_CLASSES[index]?.monthlyMin,
      );
      expect(TT_NIS_2027_CLASSES[index]?.monthlyMax).toBe(
        TT_NIS_2026_CLASSES[index]?.monthlyMax,
      );
    }
  });

  it("matches NIBTT Class I and Class XVI EE/ER weekly amounts", () => {
    expect(TT_NIS_2027_CLASSES[0]).toMatchObject({
      classCode: "I",
      employeeWeeklyAmount: 17.3,
      employerWeeklyAmount: 34.6,
    });
    expect(TT_NIS_2027_CLASSES[15]).toMatchObject({
      classCode: "XVI",
      employeeWeeklyAmount: 200.8,
      employerWeeklyAmount: 401.6,
    });
  });

  it("matches NIBTT Class Z weekly amounts for Class I and XVI bands", () => {
    expect(TT_NIS_CLASS_Z_2027_RATES[0]?.employerWeeklyAmount).toBe(2.6);
    expect(TT_NIS_CLASS_Z_2027_RATES[15]?.employerWeeklyAmount).toBe(30.13);
  });

  it("computes 2027 Class I total $51.90/wk for a mid-band salary", () => {
    const result = computeNisContribution({
      monthlySalary: 1000,
      classes: TT_NIS_2027_CLASSES,
      weeksInPeriod: 1,
    });

    expect(result.classCode).toBe("I");
    expect(result.employeeWeekly).toBe(17.3);
    expect(result.employerWeekly).toBe(34.6);
    expect(result.employeeWeekly + result.employerWeekly).toBeCloseTo(51.9, 2);
  });
});
