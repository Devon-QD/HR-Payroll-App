import { describe, expect, it } from "vitest";

import { taxableIfDifferent } from "./salary-taxable";

describe("taxableIfDifferent", () => {
  it("gives taxable pay only when it differs from gross", () => {
    expect(taxableIfDifferent({ grossPay: 10_000, monthlyTaxableEarnings: 8_500 })).toBe(8_500);
    expect(taxableIfDifferent({ grossPay: 10_000, monthlyTaxableEarnings: 0 })).toBe(0);
    expect(taxableIfDifferent({ grossPay: 10_000, monthlyTaxableEarnings: 10_000 })).toBeNull();
  });
  it("says nothing when either is unknown", () => {
    expect(taxableIfDifferent({ grossPay: null, monthlyTaxableEarnings: 1 })).toBeNull();
    expect(taxableIfDifferent({ grossPay: 1, monthlyTaxableEarnings: null })).toBeNull();
  });
});
