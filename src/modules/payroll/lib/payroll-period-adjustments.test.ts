import { describe, expect, it } from "vitest";

import {
  calculateCalendarOverlapDays,
  calculateCalendarProration,
  prorateMoney,
  prorateSegmentPay,
  resolveContractPaySegments,
} from "./payroll-period-adjustments";

const periodStart = new Date("2026-07-01T12:00:00.000Z");
const periodEnd = new Date("2026-07-31T12:00:00.000Z");

describe("calculateCalendarProration", () => {
  it("pro-rates a joiner hired mid-month by calendar days worked", () => {
    const result = calculateCalendarProration({
      periodStart,
      periodEnd,
      employeeHireDate: "2026-07-16",
      contractStartDate: "2026-07-16",
    });

    expect(result.periodDays).toBe(31);
    expect(result.workedDays).toBe(16);
    expect(result.factor).toBe(16 / 31);
    expect(prorateMoney(31_000, result.factor)).toBe(16_000);
  });

  it("pro-rates a leaver terminated mid-month by calendar days worked", () => {
    const result = calculateCalendarProration({
      periodStart,
      periodEnd,
      employeeTerminationDate: "2026-07-10",
    });

    expect(result.periodDays).toBe(31);
    expect(result.workedDays).toBe(10);
    expect(result.factor).toBe(10 / 31);
    expect(prorateMoney(31_000, result.factor)).toBe(10_000);
  });
});

describe("calculateCalendarOverlapDays", () => {
  it("counts only unpaid leave days overlapping the period", () => {
    expect(
      calculateCalendarOverlapDays({
        periodStart,
        periodEnd,
        startDate: "2026-06-29",
        endDate: "2026-07-03",
      }),
    ).toBe(3);
  });
});

describe("resolveContractPaySegments", () => {
  it("uses only the current contract when it covers the full period", () => {
    const result = resolveContractPaySegments({
      periodStart,
      periodEnd,
      employeeHireDate: "2026-06-02",
      contracts: [
        {
          id: "old",
          isCurrent: false,
          status: "SUPERSEDED",
          startDate: "2026-07-16",
          endDate: "2027-07-15",
          baseSalary: 30_000,
          jobTitle: "General Manager",
          currency: "TTD",
          allowances: [],
        },
        {
          id: "current",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-07-01",
          endDate: "2027-06-30",
          baseSalary: 30_000,
          jobTitle: "General Manager",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.contractId).toBe("current");
    expect(result.segments[0]?.days).toBe(31);
    expect(result.segments[0]?.factor).toBe(1);
    expect(prorateMoney(30_000, result.segments[0]!.factor)).toBe(30_000);
  });

  it("does not use an overlapping superseded contract that starts on/after the current start", () => {
    const result = resolveContractPaySegments({
      periodStart,
      periodEnd,
      employeeHireDate: "2026-06-02",
      contracts: [
        {
          id: "old-overlap",
          isCurrent: false,
          status: "SUPERSEDED",
          startDate: "2026-07-16",
          endDate: "2027-01-15",
          baseSalary: 18_000,
          jobTitle: "General Manager",
          currency: "TTD",
          allowances: [],
        },
        {
          id: "current",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-07-16",
          endDate: "2027-07-15",
          baseSalary: 30_000,
          jobTitle: "General Manager",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.contractId).toBe("current");
    expect(result.segments[0]?.days).toBe(16);
    expect(result.segments[0]?.baseSalary).toBe(30_000);
    expect(prorateMoney(30_000, result.segments[0]!.factor)).toBe(15_483.87);
  });

  it("pays the prior superseded rate for days before a mid-month amendment", () => {
    const result = resolveContractPaySegments({
      periodStart,
      periodEnd,
      employeeHireDate: "2026-01-01",
      contracts: [
        {
          id: "prior",
          isCurrent: false,
          status: "SUPERSEDED",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
          baseSalary: 20_000,
          jobTitle: "Manager",
          currency: "TTD",
          allowances: [],
        },
        {
          id: "current",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-07-16",
          endDate: "2026-12-31",
          baseSalary: 30_000,
          jobTitle: "Manager",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(2);
    expect(result.segments.map((segment) => segment.contractId)).toEqual([
      "prior",
      "current",
    ]);
    expect(result.segments[0]?.days).toBe(15);
    expect(result.segments[1]?.days).toBe(16);
    expect(prorateMoney(20_000, result.segments[0]!.factor)).toBe(9_677.42);
    expect(prorateMoney(30_000, result.segments[1]!.factor)).toBe(15_483.87);
  });
});

describe("resolveContractPaySegments vs probation / contract period", () => {
  const decemberStart = new Date("2026-12-01T12:00:00.000Z");
  const decemberEnd = new Date("2026-12-31T12:00:00.000Z");

  it("pays full month when contract spans the period during active probation", () => {
    // Kemba-style: probation ends mid-December; contract runs years longer.
    // Payable window must follow contract dates, not probationEndDate.
    const result = resolveContractPaySegments({
      periodStart: decemberStart,
      periodEnd: decemberEnd,
      employeeHireDate: "2026-06-08",
      contracts: [
        {
          id: "kemba-style",
          contractNumber: "CON-00039",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-06-08",
          endDate: "2029-06-07",
          // Probation anniversary would be 2026-12-08 — must not truncate pay.
          baseSalary: 21_800,
          jobTitle: "Accountant",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.days).toBe(31);
    expect(result.segments[0]?.factor).toBe(1);
    expect(result.unpaidGapDays).toBe(0);
    expect(prorateMoney(21_800, result.segments[0]!.factor)).toBe(21_800);
  });

  it("does not treat a mid-period probation anniversary as a pay end", () => {
    // If probation were wrongly used as endDate, only 8 of 31 days would pay.
    const ifProbationWereEnd = resolveContractPaySegments({
      periodStart: decemberStart,
      periodEnd: decemberEnd,
      employeeHireDate: "2026-06-08",
      contracts: [
        {
          id: "wrong-window",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-06-08",
          endDate: "2026-12-08",
          baseSalary: 21_800,
          jobTitle: "Accountant",
          currency: "TTD",
          allowances: [],
        },
      ],
    });
    expect(ifProbationWereEnd.segments[0]?.days).toBe(8);
    expect(prorateMoney(21_800, ifProbationWereEnd.segments[0]!.factor)).toBe(
      5_625.81,
    );

    const withContractPeriod = resolveContractPaySegments({
      periodStart: decemberStart,
      periodEnd: decemberEnd,
      employeeHireDate: "2026-06-08",
      contracts: [
        {
          id: "contract-period",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-06-08",
          endDate: "2029-06-07",
          baseSalary: 21_800,
          jobTitle: "Accountant",
          currency: "TTD",
          allowances: [],
        },
      ],
    });
    expect(withContractPeriod.segments[0]?.days).toBe(31);
    expect(prorateMoney(21_800, withContractPeriod.segments[0]!.factor)).toBe(
      21_800,
    );
  });

  it("prorates only from mid-month contract start (hire/contract), not probation", () => {
    const result = resolveContractPaySegments({
      periodStart: decemberStart,
      periodEnd: decemberEnd,
      employeeHireDate: "2026-12-16",
      contracts: [
        {
          id: "mid-start",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-12-16",
          endDate: "2029-12-15",
          baseSalary: 31_000,
          jobTitle: "Analyst",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.days).toBe(16);
    expect(result.segments[0]?.factor).toBe(16 / 31);
    expect(prorateMoney(31_000, result.segments[0]!.factor)).toBe(16_000);
  });

  it("pays full month after probation has already ended", () => {
    const result = resolveContractPaySegments({
      periodStart: decemberStart,
      periodEnd: decemberEnd,
      employeeHireDate: "2026-01-01",
      contracts: [
        {
          id: "post-probation",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-01-01",
          endDate: "2028-12-31",
          baseSalary: 18_000,
          jobTitle: "Clerk",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(1);
    expect(result.segments[0]?.days).toBe(31);
    expect(result.segments[0]?.factor).toBe(1);
    expect(prorateMoney(18_000, result.segments[0]!.factor)).toBe(18_000);
  });
});

describe("resolveContractPaySegments unpaid gaps", () => {
  const octoberStart = new Date("2026-10-01T12:00:00.000Z");
  const octoberEnd = new Date("2026-10-31T12:00:00.000Z");

  it("pays two non-overlapping rates and leaves mid-month gap unpaid (Hajaar-style)", () => {
    const result = resolveContractPaySegments({
      periodStart: octoberStart,
      periodEnd: octoberEnd,
      employeeHireDate: "2026-07-01",
      contracts: [
        {
          id: "term-a",
          contractNumber: "CON-00043",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          baseSalary: 5_150,
          jobTitle: "Business Operations Assistant I",
          currency: "TTD",
          allowances: [],
        },
        {
          id: "term-b",
          contractNumber: "CON-00044",
          isCurrent: false,
          status: "ACTIVE",
          startDate: "2026-10-19",
          endDate: "2029-10-18",
          baseSalary: 6_500,
          jobTitle: "Clerical Assistant",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.periodDays).toBe(31);
    expect(result.segments).toHaveLength(2);
    expect(result.segments.map((segment) => segment.contractId)).toEqual([
      "term-a",
      "term-b",
    ]);
    expect(result.segments.map((segment) => segment.jobTitle)).toEqual([
      "Business Operations Assistant I",
      "Clerical Assistant",
    ]);
    expect(result.segments[0]?.days).toBe(9);
    expect(result.segments[1]?.days).toBe(13);
    expect(prorateMoney(5_150, 18 / 31)).toBe(2_990.32);
    expect(prorateMoney(6_500, 6 / 31)).toBe(1_258.06);
    expect(result.workedDays).toBe(22);
    expect(result.unpaidGapDays).toBe(9);
    expect(prorateMoney(5_150, result.segments[0]!.factor)).toBe(1_495.16);
    expect(prorateMoney(6_500, result.segments[1]!.factor)).toBe(2_725.81);
    expect(result.segments[0]?.detail).toContain("CON-00043");
    expect(result.segments[1]?.detail).toContain("CON-00044");
    expect(result.detail).toMatch(/unpaid gap/i);
  });

  it("uses an expired prior segment when the live term starts later in the month", () => {
    const result = resolveContractPaySegments({
      periodStart: octoberStart,
      periodEnd: octoberEnd,
      employeeHireDate: "2026-07-01",
      contracts: [
        {
          id: "expired",
          contractNumber: "CON-00043",
          isCurrent: false,
          status: "EXPIRED",
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          baseSalary: 5_150,
          jobTitle: "Clerical Assistant",
          currency: "TTD",
          allowances: [],
        },
        {
          id: "live",
          contractNumber: "CON-00044",
          isCurrent: true,
          status: "ACTIVE",
          startDate: "2026-10-19",
          endDate: "2029-10-18",
          baseSalary: 6_500,
          jobTitle: "Clerical Assistant",
          currency: "TTD",
          allowances: [],
        },
      ],
    });

    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]?.contractId).toBe("expired");
    expect(result.segments[1]?.contractId).toBe("live");
    expect(result.unpaidGapDays).toBe(9);
  });
});

describe("prorateSegmentPay", () => {
  it("rounds the pro-rated total once and puts the leftover cent on base salary", () => {
    // 29 800 base + 2 500 + 700 allowances, 7–31 Dec (25 of 31 days).
    const pay = prorateSegmentPay({
      baseSalary: 29_800,
      allowances: [2_500, 700],
      factor: 25 / 31,
    });

    expect(pay.total).toBe(26_612.9);
    expect(pay.allowances).toEqual([2_016.13, 564.52]);
    expect(pay.baseSalary).toBe(24_032.25);
    expect(
      Math.round((pay.baseSalary + pay.allowances[0]! + pay.allowances[1]!) * 100),
    ).toBe(2_661_290);
  });

  it("leaves full-period pay untouched", () => {
    expect(
      prorateSegmentPay({ baseSalary: 29_800, allowances: [2_500, 700], factor: 1 }),
    ).toEqual({ baseSalary: 29_800, allowances: [2_500, 700], total: 33_000 });
  });

  it("pays nothing for a zero factor", () => {
    expect(
      prorateSegmentPay({ baseSalary: 29_800, allowances: [2_500], factor: 0 }),
    ).toEqual({ baseSalary: 0, allowances: [0], total: 0 });
  });
});
