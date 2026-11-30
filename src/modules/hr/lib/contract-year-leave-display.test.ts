import { describe, expect, it } from "vitest";

import { computeContractYearLeaveDisplay } from "./contract-year-leave-display";

const years = [
  {
    yearIndex: 1,
    periodStart: "2026-07-01",
    periodEnd: "2027-06-30",
    vacationDays: "20",
    personalDays: "5",
    additionalVacationDays: null,
    sickDays: "14",
  },
  {
    yearIndex: 2,
    periodStart: "2027-07-01",
    periodEnd: "2028-06-30",
    vacationDays: "20",
    personalDays: "5",
    additionalVacationDays: null,
    sickDays: "14",
  },
  {
    yearIndex: 3,
    periodStart: "2028-07-01",
    periodEnd: "2029-06-30",
    vacationDays: "20",
    personalDays: "5",
    additionalVacationDays: null,
    sickDays: "14",
  },
];

describe("computeContractYearLeaveDisplay", () => {
  it("shows this year’s vacation grant, not the whole-contract sum", () => {
    const display = computeContractYearLeaveDisplay({
      leaveTypeCategory: "VACATION",
      leaveTypeCode: "VAC",
      leaveYears: years,
      currentYearIndex: 1,
      usage: [],
    });

    expect(display.usedWholeContractBalanceFallback).toBe(false);
    expect(display.yearGrant).toBe(20);
    expect(display.rolledOverFromPriorYears).toBe(0);
    expect(display.remainingInYear).toBe(20);
  });

  it("rolls unused prior vacation into the current year and indicates it", () => {
    const display = computeContractYearLeaveDisplay({
      leaveTypeCategory: "VACATION",
      leaveTypeCode: "VAC",
      leaveYears: years,
      currentYearIndex: 2,
      usage: [
        {
          leaveTypeCategory: "VACATION",
          leaveTypeCode: "VAC",
          startDate: "2026-08-01",
          quantity: 5,
          bucket: "taken",
        },
      ],
    });

    expect(display.yearGrant).toBe(20);
    expect(display.rolledOverFromPriorYears).toBe(15);
    expect(display.remainingInYear).toBe(35);
  });

  it("does not roll sick leave from prior years", () => {
    const display = computeContractYearLeaveDisplay({
      leaveTypeCategory: "SICK",
      leaveTypeCode: "SICK",
      leaveYears: years,
      currentYearIndex: 2,
      usage: [
        {
          leaveTypeCategory: "SICK",
          leaveTypeCode: "SICK",
          startDate: "2026-09-01",
          quantity: 2,
          bucket: "taken",
        },
      ],
    });

    expect(display.yearGrant).toBe(14);
    expect(display.rolledOverFromPriorYears).toBe(0);
    expect(display.remainingInYear).toBe(14);
  });

  it("subtracts current-year sick usage only", () => {
    const display = computeContractYearLeaveDisplay({
      leaveTypeCategory: "SICK",
      leaveTypeCode: "SICK",
      leaveYears: years,
      currentYearIndex: 1,
      usage: [
        {
          leaveTypeCategory: "SICK",
          leaveTypeCode: "SICK",
          startDate: "2026-08-10",
          quantity: 1,
          bucket: "reserved",
        },
      ],
    });

    expect(display.reservedInYear).toBe(1);
    expect(display.remainingInYear).toBe(13);
  });

  it("falls back when the year has no grant for the type", () => {
    const display = computeContractYearLeaveDisplay({
      leaveTypeCategory: "OTHER",
      leaveTypeCode: "COMP",
      leaveYears: years,
      currentYearIndex: 1,
      usage: [],
    });

    expect(display.usedWholeContractBalanceFallback).toBe(true);
    expect(display.remainingInYear).toBeNull();
  });
});

describe("resolveYearScopedBalanceAmounts", () => {
  it("overlays year figures and keeps ledger when year grant is missing", async () => {
    const { resolveYearScopedBalanceAmounts } = await import(
      "./contract-year-leave-display"
    );

    const scoped = resolveYearScopedBalanceAmounts({
      leaveTypeCategory: "VACATION",
      leaveTypeCode: "VAC",
      leaveYears: years,
      currentYearIndex: 2,
      usage: [],
      ledger: {
        entitlement: "45",
        reserved: "0",
        taken: "0",
        availableBalance: "45",
      },
    });

    expect(scoped.yearScoped).toBe(true);
    expect(scoped.entitlement).toBe("20");
    expect(scoped.availableBalance).toBe("40");
    expect(scoped.rolledOverFromPriorYears).toBe("20");

    const fallback = resolveYearScopedBalanceAmounts({
      leaveTypeCategory: "OTHER",
      leaveTypeCode: "COMP",
      leaveYears: years,
      currentYearIndex: 1,
      usage: [],
      ledger: {
        entitlement: "3",
        reserved: "0",
        taken: "1",
        availableBalance: "2",
      },
    });

    expect(fallback.yearScoped).toBe(false);
    expect(fallback.availableBalance).toBe("2");
  });
});
