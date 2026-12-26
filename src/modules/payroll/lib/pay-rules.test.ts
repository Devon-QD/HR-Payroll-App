import { DEFAULT_SEVERANCE } from "@/src/modules/payroll/lib/severance";
import { describe, expect, it } from "vitest";

import { hourlyRateOf } from "@/src/modules/payroll/lib/pay-basis";
import {
  PAY_RULES_DEFAULT,
  checkPayRulesVersion,
  normalizePayRules,
  partMonthShares,
  payRulesOn,
  salariedHourlyRate,
  weekdaysBetween,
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
      version: {
        from: "2027-01-01",
        source: null,
        salariedHourly: "MONTHLY_HOURS",
        monthlyHours: 173.33,
        leavePay: "AVERAGE_DAY",
        averageWeeks: 8,
        partMonth: "CALENDAR_DAYS",
        unpaidLeave: "CALENDAR_DAYS",
        unpaidLeaveAllowances: false,
        payeRefund: "NONE",
        travelLimit: 1_500,
        deductionLimit: "NONE",
        deductionLimitPercent: 50,
        deductionMinimumNet: 0,
        severance: DEFAULT_SEVERANCE,
        backPay: "WHEN_PAID",
        unpaidLeaveTax: "BEFORE_TAX",
        midYearPaye: "EMPLOYED_MONTHS",
        bonusTax: "AS_MONTHLY_PAY",
        nisEstimate: "WEEKLY_52",
        nisWeeks: "MONDAYS",
        nisClass: "PERIOD_PAY",
        filingDueDay: 15,
        td4Due: "02-28",
        longDayHours: 16,
        gratuityReminderDays: [30, 60, 90],
        nisSickWaitingDays: 3,
        nisSickBenefitPercent: 60,
        nisSickClaimDays: 7,
      },
    });
    expect(checkPayRulesVersion({ from: "2027-01-01", nisSickBenefitPercent: 120 })).toEqual({ ok: false, message: "The NIS sickness benefit must be from 0 to 100%." });
    expect(checkPayRulesVersion({ from: "2027-01-01", nisSickWaitingDays: 1.5 })).toMatchObject({ ok: false });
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

describe("part of a month", () => {
  const JAN = { start: "2027-01-01", end: "2027-01-31" };
  const FEB = { start: "2027-02-01", end: "2027-02-28" };

  it("calendar days: days employed ÷ days in the month (as before)", () => {
    expect(partMonthShares("CALENDAR_DAYS", JAN, [{ start: "2027-01-18", end: "2027-01-31" }])).toEqual({ shares: [14 / 31], counted: [14], of: 31, unit: "calendar days" });
  });

  it("working days: Monday to Friday employed ÷ Monday to Friday in the month", () => {
    // 18–31 January 2027: two full weeks, 10 working days of 21.
    expect(weekdaysBetween("2027-01-18", "2027-01-31")).toBe(10);
    expect(partMonthShares("WORKING_DAYS", JAN, [{ start: "2027-01-18", end: "2027-01-31" }])).toEqual({ shares: [10 / 21], counted: [10], of: 21, unit: "working days" });
  });

  it("30-day month: days ÷ 30, a whole month in full, and parts of a whole month add up to one", () => {
    expect(partMonthShares("THIRTY_DAY", JAN, [{ start: "2027-01-18", end: "2027-01-31" }]).shares[0]).toBeCloseTo(14 / 30, 12);
    expect(partMonthShares("THIRTY_DAY", FEB, [{ start: "2027-02-01", end: "2027-02-28" }]).shares).toEqual([1]);
    const split = partMonthShares("THIRTY_DAY", JAN, [
      { start: "2027-01-01", end: "2027-01-15" },
      { start: "2027-01-16", end: "2027-01-31" },
    ]);
    expect(split.shares[0]! + split.shares[1]!).toBeCloseTo(1, 12);
    // Never more than a month.
    expect(partMonthShares("THIRTY_DAY", JAN, [{ start: "2027-01-01", end: "2027-01-30" }]).shares[0]).toBe(1);
  });

  it("keeps the new choices on saved versions, defaulting to today's behaviour", () => {
    const checked = checkPayRulesVersion({ from: "2027-01-01", partMonth: "WORKING_DAYS", unpaidLeave: "HOURS", unpaidLeaveAllowances: true });
    expect(checked).toMatchObject({ ok: true, version: { partMonth: "WORKING_DAYS", unpaidLeave: "HOURS", unpaidLeaveAllowances: true } });
    expect(checkPayRulesVersion({ from: "2027-01-01" })).toMatchObject({
      ok: true,
      version: { partMonth: "CALENDAR_DAYS", unpaidLeave: "CALENDAR_DAYS", unpaidLeaveAllowances: false },
    });
  });
});

