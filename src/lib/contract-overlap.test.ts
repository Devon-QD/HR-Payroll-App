import { describe, expect, it } from "vitest";

import {
  contractPeriodsIdentical,
  contractRangesOverlap,
  effectiveContractOccupancyEnd,
  findConflictingEmployeeContractPeriod,
  renewalOverlapsPrevious,
  SAME_PERIOD_CONTRACT_CHANGE_TYPES,
} from "@/src/lib/contract-overlap";
import {
  earliestRenewalStartDate,
  calculateContractEndDate,
} from "@/src/lib/contract-dates";

describe("contract non-overlap date rules", () => {
  it("detects overlapping inclusive ranges", () => {
    expect(
      contractRangesOverlap(
        { startDate: "2026-01-01", endDate: "2026-12-31" },
        { startDate: "2026-06-01", endDate: "2027-05-31" },
      ),
    ).toBe(true);

    expect(
      contractRangesOverlap(
        { startDate: "2026-01-01", endDate: "2026-12-31" },
        { startDate: "2027-01-01", endDate: "2027-12-31" },
      ),
    ).toBe(false);
  });

  it("treats null end date as open-ended", () => {
    expect(
      contractRangesOverlap(
        { startDate: "2025-01-01", endDate: null },
        { startDate: "2026-01-01", endDate: "2026-12-31" },
      ),
    ).toBe(true);
  });

  it("detects identical periods", () => {
    expect(
      contractPeriodsIdentical(
        { startDate: "2026-07-01", endDate: "2026-09-30" },
        { startDate: "2026-07-01", endDate: "2026-09-30" },
      ),
    ).toBe(true);
    expect(
      contractPeriodsIdentical(
        { startDate: "2026-07-01", endDate: "2026-09-30" },
        { startDate: "2026-07-01", endDate: "2026-10-30" },
      ),
    ).toBe(false);
  });

  it("shortens occupancy at early termination", () => {
    expect(
      effectiveContractOccupancyEnd({
        endDate: "2027-12-31",
        terminationDate: "2026-06-15",
      }),
    ).toBe("2026-06-15");
  });

  it("finds another contract covering the same or overlapping period", () => {
    const existing = [
      {
        id: "a",
        startDate: "2026-07-01",
        endDate: "2026-09-30",
      },
      {
        id: "b",
        startDate: "2026-10-01",
        endDate: "2026-12-31",
      },
    ];

    expect(
      findConflictingEmployeeContractPeriod({
        proposed: { startDate: "2026-07-01", endDate: "2026-09-30" },
        existing,
      })?.id,
    ).toBe("a");

    expect(
      findConflictingEmployeeContractPeriod({
        proposed: { startDate: "2026-07-01", endDate: "2026-09-30" },
        existing,
        ignoreContractId: "a",
      }),
    ).toBeNull();

    expect(
      findConflictingEmployeeContractPeriod({
        proposed: { startDate: "2027-01-01", endDate: "2027-12-31" },
        existing,
      }),
    ).toBeNull();
  });

  it("treats mid-term amendments as same-period change types", () => {
    expect(SAME_PERIOD_CONTRACT_CHANGE_TYPES.has("AMENDMENT")).toBe(true);
    expect(SAME_PERIOD_CONTRACT_CHANGE_TYPES.has("RENEWAL")).toBe(false);
  });

  it("requires renewal start after previous effective end", () => {
    expect(
      renewalOverlapsPrevious({
        previousEndDate: "2026-12-31",
        previousTerminationDate: null,
        previousStatus: "ACTIVE",
        renewalStartDate: "2026-12-31",
      }),
    ).toBe(true);

    expect(
      renewalOverlapsPrevious({
        previousEndDate: "2026-12-31",
        previousTerminationDate: null,
        previousStatus: "ACTIVE",
        renewalStartDate: "2027-01-01",
      }),
    ).toBe(false);

    expect(
      earliestRenewalStartDate({
        endDate: "2026-12-31",
        terminationDate: null,
        status: "ACTIVE",
      }),
    ).toBe("2027-01-01");
  });

  it("uses termination date when previous contract closed early", () => {
    expect(
      renewalOverlapsPrevious({
        previousEndDate: "2027-12-31",
        previousTerminationDate: "2026-06-15",
        previousStatus: "TERMINATED",
        renewalStartDate: "2026-06-15",
      }),
    ).toBe(true);

    expect(
      earliestRenewalStartDate({
        endDate: "2027-12-31",
        terminationDate: "2026-06-15",
        status: "TERMINATED",
      }),
    ).toBe("2026-06-16");
  });

  it("calculates fixed-period end dates without anniversary overlap", () => {
    expect(calculateContractEndDate("2026-01-15", "1Y")).toBe("2027-01-14");
    expect(calculateContractEndDate("2026-03-01", "1Y")).toBe("2027-02-28");
  });
});
