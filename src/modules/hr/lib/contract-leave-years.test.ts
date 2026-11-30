import { describe, expect, it } from "vitest";

import {
  applyContractLeaveYearEdit,
  splitChargeableDaysByContractYear,
  splitContractIntoLeaveYears,
  suggestedPersonalAllowanceForForm,
  suggestAdditionalVacationDays,
  summedEntitlementFromYearRows,
} from "@/src/modules/hr/lib/contract-leave-years";

describe("splitContractIntoLeaveYears", () => {
  it("splits 1 Apr 2026–31 Mar 2029 into three contract years", () => {
    const years = splitContractIntoLeaveYears(
      new Date("2026-04-01T00:00:00.000Z"),
      new Date("2029-03-31T00:00:00.000Z"),
    );

    expect(years).toHaveLength(3);
    expect(years[0]).toEqual({
      yearIndex: 1,
      periodStart: new Date("2026-04-01T00:00:00.000Z"),
      periodEnd: new Date("2027-03-31T00:00:00.000Z"),
    });
    expect(years[1]).toEqual({
      yearIndex: 2,
      periodStart: new Date("2027-04-01T00:00:00.000Z"),
      periodEnd: new Date("2028-03-31T00:00:00.000Z"),
    });
    expect(years[2]).toEqual({
      yearIndex: 3,
      periodStart: new Date("2028-04-01T00:00:00.000Z"),
      periodEnd: new Date("2029-03-31T00:00:00.000Z"),
    });
  });

  it("returns a single open-ended year when end date is null", () => {
    const years = splitContractIntoLeaveYears(
      new Date("2026-04-01T00:00:00.000Z"),
      null,
    );

    expect(years).toEqual([
      {
        yearIndex: 1,
        periodStart: new Date("2026-04-01T00:00:00.000Z"),
        periodEnd: null,
      },
    ]);
  });
});

describe("applyContractLeaveYearEdit", () => {
  it("does not change year-1 stored days when editing year 2", () => {
    const years = [
      {
        yearIndex: 1,
        periodStart: new Date("2026-04-01T00:00:00.000Z"),
        periodEnd: new Date("2027-03-31T00:00:00.000Z"),
        vacationDays: 15,
        personalDays: 5,
        additionalVacationDays: null,
        sickDays: 14,
      },
      {
        yearIndex: 2,
        periodStart: new Date("2027-04-01T00:00:00.000Z"),
        periodEnd: new Date("2028-03-31T00:00:00.000Z"),
        vacationDays: 15,
        personalDays: null,
        additionalVacationDays: 2,
        sickDays: 14,
      },
    ];

    const next = applyContractLeaveYearEdit(years, {
      yearIndex: 2,
      vacationDays: 18,
      personalDays: 3,
      additionalVacationDays: 5,
      sickDays: 10,
    });

    expect(next[0]).toEqual(years[0]);
    expect(next[1]).toMatchObject({
      yearIndex: 2,
      vacationDays: 18,
      personalDays: 3,
      additionalVacationDays: 5,
      sickDays: 10,
    });
  });
});

describe("splitChargeableDaysByContractYear", () => {
  it("splits chargeable days that span two contract years", () => {
    const periods = splitContractIntoLeaveYears(
      new Date("2026-04-01T00:00:00.000Z"),
      new Date("2029-03-31T00:00:00.000Z"),
    );

    const buckets = splitChargeableDaysByContractYear(
      [
        { date: "2027-03-30", quantity: 1 },
        { date: "2027-03-31", quantity: 1 },
        { date: "2027-04-01", quantity: 1 },
        { date: "2027-04-02", quantity: 0.5 },
        { date: "2027-04-03", quantity: 0 },
      ],
      periods,
    );

    expect(buckets).toEqual([
      { yearIndex: 1, quantity: 2 },
      { yearIndex: 2, quantity: 1.5 },
    ]);
  });
});

describe("suggestedPersonalAllowanceForForm", () => {
  it("suggests 5 when vacation is positive and personal is blank", () => {
    expect(suggestedPersonalAllowanceForForm("15", "")).toBe("5");
    expect(suggestedPersonalAllowanceForForm(20, null)).toBe("5");
  });

  it("does not turn blank personal into 5 as a stored value helper", () => {
    // Suggestion is separate from storage — blank personal stays blank/null for persist.
    expect(suggestedPersonalAllowanceForForm("15", "")).toBe("5");
    expect(suggestedPersonalAllowanceForForm("15", undefined)).toBe("5");
    // Once the user typed a value (including 0), no suggestion.
    expect(suggestedPersonalAllowanceForForm("15", "0")).toBeNull();
    expect(suggestedPersonalAllowanceForForm("15", "3")).toBeNull();
    // No vacation → no suggestion to write.
    expect(suggestedPersonalAllowanceForForm("", "")).toBeNull();
    expect(suggestedPersonalAllowanceForForm("0", "")).toBeNull();
  });
});

describe("suggestAdditionalVacationDays", () => {
  it("returns additional days after the completed-year threshold", () => {
    expect(
      suggestAdditionalVacationDays({
        hireDate: "2020-04-01",
        yearStart: "2025-04-01",
        afterCompletedYears: 5,
        additionalDays: 2,
      }),
    ).toBe(2);

    expect(
      suggestAdditionalVacationDays({
        hireDate: "2020-04-01",
        yearStart: "2024-04-01",
        afterCompletedYears: 5,
        additionalDays: 2,
      }),
    ).toBe(0);
  });

  it("returns null when inputs are missing", () => {
    expect(
      suggestAdditionalVacationDays({
        hireDate: null,
        yearStart: "2025-04-01",
        afterCompletedYears: 5,
        additionalDays: 2,
      }),
    ).toBeNull();
  });
});

describe("summedEntitlementFromYearRows", () => {
  it("sums vacation+additional only for rows that set either field", () => {
    expect(
      summedEntitlementFromYearRows([
        { vacationDays: 15, additionalVacationDays: null, sickDays: 14 },
        { vacationDays: null, additionalVacationDays: 2, sickDays: null },
        { vacationDays: null, additionalVacationDays: null, personalDays: 5 },
      ]),
    ).toEqual({
      vacation: 17,
      sick: 14,
      personal: 5,
    });
  });

  it("returns null vacation when no year has vacation/additional filled", () => {
    expect(
      summedEntitlementFromYearRows([
        { vacationDays: null, additionalVacationDays: null, sickDays: null },
      ]),
    ).toEqual({
      vacation: null,
      sick: null,
      personal: null,
    });
  });
});
