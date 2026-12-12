import { describe, expect, it } from "vitest";

import {
  fixableTaxProfileYear,
  parseTaxProfileYear,
  taxProfileHref,
  taxProfileYearChoices,
} from "./tax-profile-year";
import { taxYearProfileWarnings } from "./tax-year-readiness";

const TODAY = "2026-12-12";

describe("tax profile year", () => {
  it("offers this year and next year", () => {
    expect(taxProfileYearChoices(TODAY)).toEqual([2026, 2027]);
    expect(taxProfileYearChoices("2027-01-01")).toEqual([2027, 2028]);
  });

  it("accepts only an offered year and otherwise uses this year", () => {
    expect(parseTaxProfileYear("2027", TODAY)).toBe(2027);
    for (const value of [undefined, "", "2025", "2028", "2027x", ["2027"]]) {
      expect(parseTaxProfileYear(value, TODAY)).toBe(2026);
    }
  });

  it("links to the form for the year", () => {
    expect(taxProfileHref("e1", 2027)).toBe("/payroll/employees/e1?year=2027#tax");
  });

  it("recognises both tax profile notices as they are really worded", () => {
    for (const profile of [null, { hasProfile: true, td1Submitted: false }]) {
      const [notice] = taxYearProfileWarnings({
        taxYear: 2027,
        workforceCategory: "EMPLOYEE",
        exemptFromPaye: false,
        profile,
      });
      expect(fixableTaxProfileYear(notice, TODAY)).toBe(2027);
      expect(fixableTaxProfileYear(notice, "2028-02-01")).toBeNull();
    }
    expect(fixableTaxProfileYear("BIR number missing.", TODAY)).toBeNull();
  });
});
