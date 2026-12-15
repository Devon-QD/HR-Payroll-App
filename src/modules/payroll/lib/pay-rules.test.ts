import { describe, expect, it } from "vitest";

import { hourlyRateOf } from "@/src/modules/payroll/lib/pay-basis";
import {
  PAY_RULES_DEFAULT,
  checkPayRulesVersion,
  normalizePayRules,
  payRulesOn,
  salariedHourlyRate,
  weekdaysInMonth,
} from "@/src/modules/payroll/lib/pay-rules";

const DEFAULT = PAY_RULES_DEFAULT[0]!;

describe("hourly rate for a monthly salary", () => {
  it("by default: × 12 ÷ 52 ÷ hours a week", () => {
    expect(salariedHourlyRate({ monthly: 5200, hoursPerWeek: 40, rules: DEFAULT, month: "2027-01-01" })).toBeCloseTo(30, 10);
    expect(hourlyRateOf({ basis: "SALARIED", rate: 5200 })).toBeCloseTo(30, 10);
  });

  it("a fixed number of hours a month", () => {
    const rules = { ...DEFAULT, salariedHourly: "MONTHLY_HOURS" as const, monthlyHours: 160 };
    expect(salariedHourlyRate({ monthly: 4000, hoursPerWeek: 40, rules, month: "2027-01-01" })).toBe(25);
    expect(hourlyRateOf({ basis: "SALARIED", rate: 4000, rules, month: "2027-01-31" })).toBe(25);
  });

  it("the month's working days × hours a day", () => {
    // January 2027 has 21 weekdays; 40 hours a week is 8 a day.
    expect(weekdaysInMonth("2027-01-15")).toBe(21);
    const rules = { ...DEFAULT, salariedHourly: "WORKING_DAYS" as const };
    expect(salariedHourlyRate({ monthly: 3360, hoursPerWeek: 40, rules, month: "2027-01-01" })).toBe(20);
  });

  it("daily and hourly rates ignore the salary rule", () => {
    const rules = { ...DEFAULT, salariedHourly: "MONTHLY_HOURS" as const, monthlyHours: 100 };
    expect(hourlyRateOf({ basis: "DAILY", rate: 164, rules })).toBe(20.5);
    expect(hourlyRateOf({ basis: "HOURLY", rate: 25, rules })).toBe(25);
  });
});

describe("pay rules versions", () => {
  it("checks a version and refuses bad numbers", () => {
    expect(checkPayRulesVersion({ from: "2027-01-01", salariedHourly: "MONTHLY_HOURS", monthlyHours: "173.333", leavePay: "AVERAGE_DAY", averageWeeks: "8" })).toEqual({
      ok: true,
      version: { from: "2027-01-01", source: null, salariedHourly: "MONTHLY_HOURS", monthlyHours: 173.33, leavePay: "AVERAGE_DAY", averageWeeks: 8 },
    });
    expect(checkPayRulesVersion({ from: "", salariedHourly: "WEEKLY_HOURS" })).toMatchObject({ ok: false });
    expect(checkPayRulesVersion({ from: "2027-01-01", averageWeeks: 0 })).toEqual({ ok: false, message: "Weeks to average must be a whole number from 1 to 52." });
    expect(checkPayRulesVersion({ from: "2027-01-01", monthlyHours: 0 })).toEqual({ ok: false, message: "Hours a month must be between 1 and 744." });
  });

  it("uses the version in force on a day", () => {
    const versions = normalizePayRules([
      { ...DEFAULT, from: "2027-03-01", leavePay: "AVERAGE_DAY" },
      DEFAULT,
      { junk: true },
    ]);
    expect(versions.map((version) => version.from)).toEqual(["2015-01-01", "2027-03-01"]);
    expect(payRulesOn(versions, "2027-02-28").leavePay).toBe("NORMAL_DAY");
    expect(payRulesOn(versions, "2027-03-01").leavePay).toBe("AVERAGE_DAY");
  });
});
