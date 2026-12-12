import { describe, expect, it } from "vitest";

import {
  payeConfigTaxYearWarning,
  taxProfileApplies,
  taxYearProfileWarnings,
} from "./tax-year-readiness";

describe("taxYearProfileWarnings", () => {
  it("flags PAYE-liable employees and board members with no profile for the year", () => {
    for (const [category, exempt] of [
      ["EMPLOYEE", false],
      ["BOARD", false],
      ["BOARD", true],
      ["AGENT", false],
    ] as const) {
      const warnings = taxYearProfileWarnings({
        taxYear: 2027,
        workforceCategory: category,
        exemptFromPaye: exempt,
        profile: null,
      });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("No 2027 tax profile / TD1");
    }
  });

  it("skips non-board payees exempt from PAYE", () => {
    expect(
      taxProfileApplies({ workforceCategory: "EMPLOYEE", exemptFromPaye: true }),
    ).toBe(false);
    expect(
      taxYearProfileWarnings({
        taxYear: 2027,
        workforceCategory: "CONTRACTOR",
        exemptFromPaye: true,
        profile: null,
      }),
    ).toEqual([]);
  });

  it("flags a profile without TD1 and passes a complete one", () => {
    expect(
      taxYearProfileWarnings({
        taxYear: 2027,
        workforceCategory: "EMPLOYEE",
        exemptFromPaye: false,
        profile: { hasProfile: true, td1Submitted: false },
      }),
    ).toEqual([
      "2027 tax profile has no TD1 recorded. PAYE is higher because no personal allowance is given.",
    ]);
    expect(
      taxYearProfileWarnings({
        taxYear: 2027,
        workforceCategory: "EMPLOYEE",
        exemptFromPaye: false,
        profile: { hasProfile: true, td1Submitted: true },
      }),
    ).toEqual([]);
  });
});

describe("payeConfigTaxYearWarning", () => {
  const v2026 = { effectiveFrom: "2026-01-01", effectiveTo: null, isActive: true };

  it("warns that 2026 rates carry forward into a 2027 period", () => {
    expect(
      payeConfigTaxYearWarning({
        taxYear: 2027,
        asOf: "2027-01-31",
        versions: [v2026],
      }),
    ).toBe("2026 rates carry forward until a 2027 PAYE configuration is added.");
  });

  it("is silent when a version starts in the tax year", () => {
    expect(
      payeConfigTaxYearWarning({ taxYear: 2026, asOf: "2026-12-31", versions: [v2026] }),
    ).toBeNull();
    expect(
      payeConfigTaxYearWarning({
        taxYear: 2027,
        asOf: "2027-01-31",
        versions: [v2026, { effectiveFrom: "2027-01-01", effectiveTo: null, isActive: true }],
      }),
    ).toBeNull();
  });

  it("ignores inactive versions and reports when nothing covers the period", () => {
    expect(
      payeConfigTaxYearWarning({
        taxYear: 2027,
        asOf: "2027-01-31",
        versions: [{ effectiveFrom: "2027-01-01", effectiveTo: null, isActive: false }],
      }),
    ).toContain("No PAYE configuration covers 2027");
    expect(
      payeConfigTaxYearWarning({
        taxYear: 2027,
        asOf: "2027-01-31",
        versions: [{ ...v2026, effectiveTo: "2026-12-31" }],
      }),
    ).toContain("No PAYE configuration covers 2027");
  });
});
