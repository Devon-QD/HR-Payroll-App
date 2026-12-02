import { describe, expect, it } from "vitest";

import {
  buildTaxYearChecklist,
  checklistTaxYear,
  rateTableStatus,
} from "@/src/modules/payroll/lib/tax-year-checklist";

describe("checklistTaxYear", () => {
  it("looks ahead from October and keeps checking through March", () => {
    expect(checklistTaxYear("2026-09-30")).toBeNull();
    expect(checklistTaxYear("2026-10-01")).toBe(2027);
    expect(checklistTaxYear("2026-12-02")).toBe(2027);
    expect(checklistTaxYear("2027-01-15")).toBe(2027);
    expect(checklistTaxYear("2027-03-31")).toBe(2027);
    expect(checklistTaxYear("2027-04-01")).toBeNull();
  });
});

describe("rateTableStatus", () => {
  const versions = [
    { id: "a", effectiveFrom: "2025-01-01" },
    { id: "b", effectiveFrom: "2026-01-01" },
    { id: "old", effectiveFrom: "2026-06-01", isActive: false },
  ];

  it("offers the latest earlier active version to copy when the year is missing", () => {
    expect(rateTableStatus(2027, versions)).toEqual({
      hasYear: false,
      copyFromId: "b",
      latestYear: 2026,
    });
  });

  it("is done once a version starts in the year", () => {
    expect(
      rateTableStatus(2027, [...versions, { id: "c", effectiveFrom: "2027-01-01" }]).hasYear,
    ).toBe(true);
  });

  it("ignores inactive versions", () => {
    expect(
      rateTableStatus(2027, [{ id: "x", effectiveFrom: "2027-01-01", isActive: false }]).hasYear,
    ).toBe(false);
  });
});

describe("buildTaxYearChecklist", () => {
  const done = { hasYear: true, copyFromId: null, latestYear: 2026 };

  it("is complete only when every rate table and every TD1 is in", () => {
    const base = {
      taxYear: 2027,
      paye: done,
      healthSurcharge: done,
      nisYears: [2026, 2027],
      profiles: { needing: 3, withProfile: 3, withTd1: 3 },
    };
    expect(buildTaxYearChecklist(base).complete).toBe(true);
    expect(
      buildTaxYearChecklist({ ...base, profiles: { needing: 3, withProfile: 3, withTd1: 2 } })
        .complete,
    ).toBe(false);
    expect(buildTaxYearChecklist({ ...base, nisYears: [2026] }).nis).toEqual({
      hasYear: false,
      latestYear: 2026,
    });
  });
});
