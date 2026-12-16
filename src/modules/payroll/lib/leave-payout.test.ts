import { describe, expect, it } from "vitest";
import {
  contractDayHours,
  leavePayoutAmount,
  leavePayoutHourlyRate,
  leavePayoutQuantity,
} from "@/src/modules/payroll/lib/leave-payout";
import { PAY_RULES_DEFAULT } from "@/src/modules/payroll/lib/pay-rules";

const balance = { cycleStart: "2026-07-01", cycleEnd: "2027-06-30", entitlement: 20, available: 12, closeExpired: 0, paidQuantity: null };

describe("leavePayoutQuantity", () => {
  it("pays everything left when the contract runs to the cycle end", () => {
    expect(leavePayoutQuantity(balance, "2027-06-30")).toEqual({ quantity: 12, unearned: 0 });
  });
  it("leaves out the part of the year's leave for days after an early last day", () => {
    // 365-day cycle; 181 days after 31 Dec: 20 × 181 / 365 = 9.92 unearned
    const result = leavePayoutQuantity(balance, "2026-12-31");
    expect(result.unearned).toBe(9.92);
    expect(result.quantity).toBe(2.08);
  });
  it("never goes below zero", () => {
    expect(leavePayoutQuantity({ ...balance, available: 2 }, "2026-08-31").quantity).toBe(0);
  });
  it("adds back what the cycle close took, since it is paid instead", () => {
    expect(leavePayoutQuantity({ ...balance, available: 0, closeExpired: 12 }, "2027-06-30").quantity).toBe(12);
  });
  it("once posted, keeps showing what was paid (the balance is now 0)", () => {
    expect(leavePayoutQuantity({ ...balance, available: 0, paidQuantity: 12 }, "2027-06-30").quantity).toBe(12);
  });
});

describe("leave payout rate", () => {
  const rules = PAY_RULES_DEFAULT[0]!;
  it("salary: the Pay rules' hourly rate × hours in a day", () => {
    const hourly = leavePayoutHourlyRate({ payBasis: "SALARIED", rate: 5_200, hoursPerDay: 8, hoursPerWeek: 40, rules, month: "2027-06-01" });
    expect(hourly).toBeCloseTo(30, 6);
    expect(leavePayoutAmount({ leaveTypeName: "Vacation", quantity: 12, unit: "DAYS", hourlyRate: hourly, hoursPerDay: 8 })).toEqual({
      amount: 2_880,
      detail: "Vacation: 12 days × 240.00 a day",
    });
  });
  it("daily rate: a day is the day rate", () => {
    const hourly = leavePayoutHourlyRate({ payBasis: "DAILY", rate: 400, hoursPerDay: 8, hoursPerWeek: null, rules, month: "2027-06-01" });
    expect(leavePayoutAmount({ leaveTypeName: "Vacation", quantity: 2.5, unit: "DAYS", hourlyRate: hourly, hoursPerDay: 8 }).amount).toBe(1_000);
  });
  it("hours leave is paid by the hour", () => {
    expect(leavePayoutAmount({ leaveTypeName: "Time off", quantity: 6, unit: "HOURS", hourlyRate: 25, hoursPerDay: 8 })).toEqual({
      amount: 150,
      detail: "Time off: 6 hours × 25.00 an hour",
    });
  });
  it("hours in a day", () => {
    expect(contractDayHours({ hoursPerDay: 7.5, hoursPerWeek: 40 })).toBe(7.5);
    expect(contractDayHours({ hoursPerDay: null, hoursPerWeek: 37.5 })).toBe(7.5);
    expect(contractDayHours({ hoursPerDay: null, hoursPerWeek: null })).toBe(8);
  });
});
