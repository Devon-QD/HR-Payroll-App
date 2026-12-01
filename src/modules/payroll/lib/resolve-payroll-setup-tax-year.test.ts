import { describe, expect, it } from "vitest";

import { resolvePayrollSetupTaxYear } from "@/src/modules/payroll/lib/resolve-payroll-setup-tax-year";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";

describe("resolvePayrollSetupTaxYear", () => {
  it("uses an explicit period tax year when provided", () => {
    expect(resolvePayrollSetupTaxYear(2027)).toBe(2027);
    expect(resolvePayrollSetupTaxYear(2026.9)).toBe(2026);
  });

  it("defaults to today’s statutory tax year for admin setup views", () => {
    const todayYear = taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));
    expect(resolvePayrollSetupTaxYear()).toBe(todayYear);
    expect(resolvePayrollSetupTaxYear(undefined)).toBe(todayYear);
  });
});
