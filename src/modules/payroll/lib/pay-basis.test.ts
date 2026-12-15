import { describe, expect, it } from "vitest";

import { hourlyRateOf, isSalaried, parsePayBasis, payBasisNotPaidYet } from "./pay-basis";

describe("pay basis", () => {
  it("works out an hourly rate for each basis", () => {
    expect(hourlyRateOf({ basis: "HOURLY", rate: 25 })).toBe(25);
    expect(hourlyRateOf({ basis: "DAILY", rate: 164 })).toBe(20.5);
    expect(hourlyRateOf({ basis: "DAILY", rate: 150, hoursPerDay: 7.5 })).toBe(20);
    expect(hourlyRateOf({ basis: "SALARIED", rate: 5200, hoursPerWeek: 40 })).toBeCloseTo(30, 10);
    expect(hourlyRateOf({ basis: "SALARIED", rate: 5200 })).toBeCloseTo(30, 10);
  });

  it("reads only known bases", () => {
    expect(parsePayBasis("HOURLY")).toBe("HOURLY");
    expect(parsePayBasis("weekly")).toBeNull();
    expect(isSalaried(null)).toBe(true);
    expect(isSalaried("DAILY")).toBe(false);
  });

  it("holds daily and hourly contracts out of monthly pay with a reason", () => {
    expect(payBasisNotPaidYet("SALARIED")).toBeNull();
    expect(payBasisNotPaidYet("HOURLY")).toMatch(/hours worked/);
  });
});
