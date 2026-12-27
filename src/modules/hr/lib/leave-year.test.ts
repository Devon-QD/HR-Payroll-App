import { describe, expect, it } from "vitest";

import { planCarryForward } from "@/src/modules/hr/lib/leave-accrual";
import {
  anniversaryInYear,
  cycleContaining,
  cycleEntitlementDays,
  leaveYearContaining,
  parseLeaveYearSettings,
  planLeaveCycles,
  previewYearEndLoss,
  resolveLeaveYearBasis,
  usesRollingLeaveCycles,
} from "@/src/modules/hr/lib/leave-year";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const windows = (cycles: { start: Date; end: Date }[]) =>
  cycles.map((cycle) => `${iso(cycle.start)}..${iso(cycle.end)}`);

describe("leave year setting", () => {
  it("defaults to the contract period when missing or unreadable", () => {
    const counting = { partMonths: "WHOLE_MONTH", serviceMonths: "COMPLETED", serviceFrom: "HIRE_DATE", serviceBreakDays: 0 };
    expect(parseLeaveYearSettings(null)).toEqual({ basis: "CONTRACT_PERIOD", ...counting });
    expect(parseLeaveYearSettings({ basis: "FISCAL" })).toEqual({
      basis: "CONTRACT_PERIOD",
      ...counting,
    });
    expect(parseLeaveYearSettings([])).toEqual({ basis: "CONTRACT_PERIOD", ...counting });
    expect(parseLeaveYearSettings({ basis: "CALENDAR_YEAR" })).toEqual({
      basis: "CALENDAR_YEAR",
      ...counting,
    });
  });

  it("lets a leave type override the organisation", () => {
    expect(resolveLeaveYearBasis("CALENDAR_YEAR", null)).toBe("CALENDAR_YEAR");
    expect(resolveLeaveYearBasis("CALENDAR_YEAR", "ANNIVERSARY")).toBe(
      "ANNIVERSARY",
    );
    expect(resolveLeaveYearBasis("ANNIVERSARY", "nonsense")).toBe(
      "ANNIVERSARY",
    );
  });

  it("rolls only open-ended contracts under the contract-period default", () => {
    expect(usesRollingLeaveCycles("CONTRACT_PERIOD", d("2027-06-30"))).toBe(
      false,
    );
    expect(usesRollingLeaveCycles("CONTRACT_PERIOD", null)).toBe(true);
    expect(usesRollingLeaveCycles("CALENDAR_YEAR", d("2027-06-30"))).toBe(true);
  });
});

describe("leaveYearContaining", () => {
  it("calendar year is 1 Jan to 31 Dec", () => {
    const year = leaveYearContaining({
      basis: "CALENDAR_YEAR",
      date: d("2026-07-15"),
    });
    expect(iso(year.start)).toBe("2026-01-01");
    expect(iso(year.end)).toBe("2026-12-31");
  });

  it("anniversary year runs from the hire date to the day before the next", () => {
    const anchor = d("2019-04-10");
    const before = leaveYearContaining({
      basis: "ANNIVERSARY",
      date: d("2026-04-09"),
      anchor,
    });
    expect(windows([before])).toEqual(["2025-04-10..2026-04-09"]);
    const on = leaveYearContaining({
      basis: "ANNIVERSARY",
      date: d("2026-04-10"),
      anchor,
    });
    expect(windows([on])).toEqual(["2026-04-10..2027-04-09"]);
  });

  it("29 February hires start on 28 February in non-leap years", () => {
    const anchor = d("2024-02-29");
    expect(iso(anniversaryInYear(anchor, 2025))).toBe("2025-02-28");
    expect(iso(anniversaryInYear(anchor, 2028))).toBe("2028-02-29");
    const year = leaveYearContaining({
      basis: "ANNIVERSARY",
      date: d("2027-06-01"),
      anchor,
    });
    expect(windows([year])).toEqual(["2027-02-28..2028-02-28"]);
    const leap = leaveYearContaining({
      basis: "ANNIVERSARY",
      date: d("2028-03-01"),
      anchor,
    });
    expect(windows([leap])).toEqual(["2028-02-29..2029-02-27"]);
  });
});

describe("planLeaveCycles", () => {
  it("keeps one contract-period cycle for fixed-term contracts", () => {
    const cycles = planLeaveCycles({
      basis: "CONTRACT_PERIOD",
      contractStart: d("2026-03-01"),
      contractEnd: d("2029-02-28"),
      through: d("2028-01-01"),
    });
    expect(windows(cycles)).toEqual(["2026-03-01..2029-02-28"]);
    expect(cycles[0]?.partialStart).toBe(false);
  });

  it("calendar year: mid-year start gets a part year, then full years", () => {
    const cycles = planLeaveCycles({
      basis: "CALENDAR_YEAR",
      contractStart: d("2025-07-15"),
      contractEnd: null,
      through: d("2027-03-01"),
    });
    expect(windows(cycles)).toEqual([
      "2025-07-15..2025-12-31",
      "2026-01-01..2026-12-31",
      "2027-01-01..2027-12-31",
    ]);
    expect(cycles.map((cycle) => cycle.partialStart)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("only creates the cycle for the year in progress (no future years)", () => {
    const cycles = planLeaveCycles({
      basis: "CALENDAR_YEAR",
      contractStart: d("2026-01-01"),
      contractEnd: null,
      through: d("2026-12-31"),
    });
    expect(windows(cycles)).toEqual(["2026-01-01..2026-12-31"]);
  });

  it("always includes the first cycle for a contract starting later", () => {
    const cycles = planLeaveCycles({
      basis: "CALENDAR_YEAR",
      contractStart: d("2027-02-01"),
      contractEnd: null,
      through: d("2026-12-04"),
    });
    expect(windows(cycles)).toEqual(["2027-02-01..2027-12-31"]);
  });

  it("anniversary: follows the hire date, not the contract start", () => {
    const cycles = planLeaveCycles({
      basis: "ANNIVERSARY",
      contractStart: d("2026-01-01"),
      contractEnd: null,
      hireDate: d("2018-09-01"),
      through: d("2026-10-01"),
    });
    expect(windows(cycles)).toEqual([
      "2026-01-01..2026-08-31",
      "2026-09-01..2027-08-31",
    ]);
    expect(cycles[0]?.partialStart).toBe(true);
    expect(cycles[1]?.partialStart).toBe(false);
  });

  it("anniversary across leap years from a 29 February hire", () => {
    const cycles = planLeaveCycles({
      basis: "ANNIVERSARY",
      contractStart: d("2024-02-29"),
      contractEnd: null,
      hireDate: d("2024-02-29"),
      through: d("2028-03-01"),
    });
    expect(windows(cycles)).toEqual([
      "2024-02-29..2025-02-27",
      "2025-02-28..2026-02-27",
      "2026-02-28..2027-02-27",
      "2027-02-28..2028-02-28",
      "2028-02-29..2029-02-27",
    ]);
  });

  it("open-ended contract-period basis rolls from the contract start", () => {
    const cycles = planLeaveCycles({
      basis: "CONTRACT_PERIOD",
      contractStart: d("2025-05-20"),
      contractEnd: null,
      hireDate: d("2010-01-01"),
      through: d("2026-06-01"),
    });
    expect(windows(cycles)).toEqual([
      "2025-05-20..2026-05-19",
      "2026-05-20..2027-05-19",
    ]);
    expect(cycles.every((cycle) => !cycle.partialStart)).toBe(true);
  });

  it("calendar year for a fixed-term contract is clipped at the end", () => {
    const cycles = planLeaveCycles({
      basis: "CALENDAR_YEAR",
      contractStart: d("2026-04-01"),
      contractEnd: d("2027-09-30"),
      through: d("2030-01-01"),
    });
    expect(windows(cycles)).toEqual([
      "2026-04-01..2026-12-31",
      "2027-01-01..2027-09-30",
    ]);
    expect(cycles[1]?.partialEnd).toBe(true);
  });

  it("cycles are contiguous with no gaps or overlaps", () => {
    const cycles = planLeaveCycles({
      basis: "ANNIVERSARY",
      contractStart: d("2020-11-30"),
      contractEnd: null,
      hireDate: d("2020-11-30"),
      through: d("2026-12-04"),
    });
    for (let index = 1; index < cycles.length; index += 1) {
      const previousEnd = cycles[index - 1]!.end;
      const next = new Date(previousEnd);
      next.setUTCDate(next.getUTCDate() + 1);
      expect(iso(cycles[index]!.start)).toBe(iso(next));
    }
    expect(cycleContaining(cycles, d("2026-12-04"))?.start).toEqual(
      d("2026-11-30"),
    );
  });
});

describe("cycleEntitlementDays", () => {
  const full = {
    start: d("2026-01-01"),
    end: d("2026-12-31"),
    partialStart: false,
    partialEnd: false,
  };

  it("grants the full annual entitlement for a full year", () => {
    expect(
      cycleEntitlementDays({
        annualEntitlement: 15,
        cycle: full,
        prorateFirstYear: true,
        prorateFinalYear: true,
      }),
    ).toBe(15);
  });

  it("pro-rates a mid-year start by months when the rule says so", () => {
    const firstYear = {
      start: d("2026-07-01"),
      end: d("2026-12-31"),
      partialStart: true,
      partialEnd: false,
    };
    expect(
      cycleEntitlementDays({
        annualEntitlement: 15,
        cycle: firstYear,
        prorateFirstYear: true,
        prorateFinalYear: false,
      }),
    ).toBe(7.5);
    // A part month counts as a month (same as contract-period entitlement).
    expect(
      cycleEntitlementDays({
        annualEntitlement: 12,
        cycle: { ...firstYear, start: d("2026-07-20") },
        prorateFirstYear: true,
        prorateFinalYear: false,
      }),
    ).toBe(6);
    expect(
      cycleEntitlementDays({
        annualEntitlement: 15,
        cycle: firstYear,
        prorateFirstYear: false,
        prorateFinalYear: true,
      }),
    ).toBe(15);
  });

  it("pro-rates the final part year only with prorateFinalYear", () => {
    const finalYear = {
      start: d("2027-01-01"),
      end: d("2027-03-31"),
      partialStart: false,
      partialEnd: true,
    };
    expect(
      cycleEntitlementDays({
        annualEntitlement: 20,
        cycle: finalYear,
        prorateFirstYear: true,
        prorateFinalYear: true,
      }),
    ).toBe(5);
    expect(
      cycleEntitlementDays({
        annualEntitlement: 20,
        cycle: finalYear,
        prorateFirstYear: true,
        prorateFinalYear: false,
      }),
    ).toBe(20);
  });

  it("an anniversary year in a leap year is still one full year", () => {
    expect(
      cycleEntitlementDays({
        annualEntitlement: 14,
        cycle: {
          start: d("2027-02-28"),
          end: d("2028-02-28"),
          partialStart: false,
          partialEnd: false,
        },
        prorateFirstYear: true,
        prorateFinalYear: true,
      }),
    ).toBe(14);
  });
});

describe("previewYearEndLoss", () => {
  it("caps carry-over at the limit and loses the rest", () => {
    const preview = previewYearEndLoss({
      cycleEnd: d("2026-12-31"),
      availableBalance: 12,
      carryForwardAllowed: true,
      carryForwardLimit: 5,
      carryForwardExpiryDays: 90,
      hasNextCycle: true,
    });
    expect(preview).toMatchObject({ carried: 5, lost: 7 });
    expect(iso(preview.carryUseBy!)).toBe("2027-03-31");
  });

  it("matches the carry-forward job's split", () => {
    for (const [available, allowed, limit] of [
      [12, true, 5],
      [3, true, 5],
      [9.5, true, null],
      [8, false, 5],
      [0, true, 5],
    ] as const) {
      const job = planCarryForward({
        availableBalance: available,
        carryForwardAllowed: allowed,
        carryForwardLimit: limit,
      });
      const preview = previewYearEndLoss({
        cycleEnd: d("2026-12-31"),
        availableBalance: available,
        carryForwardAllowed: allowed,
        carryForwardLimit: limit,
        carryForwardExpiryDays: null,
        hasNextCycle: true,
      });
      expect(preview.carried).toBe(job.carryQuantity);
      expect(preview.lost).toBe(job.expireQuantity);
    }
  });

  it("loses everything when the contract ends with this cycle", () => {
    expect(
      previewYearEndLoss({
        cycleEnd: d("2027-06-30"),
        availableBalance: 6,
        carryForwardAllowed: true,
        carryForwardLimit: 10,
        carryForwardExpiryDays: 30,
        hasNextCycle: false,
      }),
    ).toMatchObject({ carried: 0, lost: 6, carryUseBy: null });
  });

  it("carried leave without an expiry has no use-by date", () => {
    const preview = previewYearEndLoss({
      cycleEnd: d("2026-12-31"),
      availableBalance: 4,
      carryForwardAllowed: true,
      carryForwardLimit: null,
      carryForwardExpiryDays: null,
      hasNextCycle: true,
    });
    expect(preview).toMatchObject({ carried: 4, lost: 0, carryUseBy: null });
  });
});
