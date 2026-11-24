import { describe, expect, it } from "vitest";

import {
  countMondaysCoveredByRanges,
  countMondaysInMonth,
  countMondaysInRange,
  listMondaysInRange,
} from "./contribution-weeks";

describe("countMondaysInRange / countMondaysInMonth", () => {
  it("July 2026 has 4 Mondays", () => {
    expect(countMondaysInMonth(2026, 7)).toBe(4);
    expect(
      countMondaysInRange(
        new Date("2026-07-01T12:00:00.000Z"),
        new Date("2026-07-31T12:00:00.000Z"),
      ),
    ).toBe(4);
  });

  it("August 2026 has 5 Mondays (month ends on Monday)", () => {
    expect(countMondaysInMonth(2026, 8)).toBe(5);
    expect(
      countMondaysInRange(
        new Date("2026-08-01T12:00:00.000Z"),
        new Date("2026-08-31T12:00:00.000Z"),
      ),
    ).toBe(5);
  });

  it("counts when the month starts on Monday", () => {
    // June 2026 starts Monday 1 June → 1, 8, 15, 22, 29
    expect(countMondaysInMonth(2026, 6)).toBe(5);
  });

  it("returns 0 for inverted ranges", () => {
    expect(
      countMondaysInRange(
        new Date("2026-08-31T12:00:00.000Z"),
        new Date("2026-08-01T12:00:00.000Z"),
      ),
    ).toBe(0);
  });

  it("counts a single Monday-only period", () => {
    expect(
      countMondaysInRange(
        new Date("2026-08-31T12:00:00.000Z"),
        new Date("2026-08-31T12:00:00.000Z"),
      ),
    ).toBe(1);
  });

  it("lists October 2026 Mondays in week order", () => {
    expect(
      listMondaysInRange("2026-10-01", "2026-10-31").map((date) =>
        date.toISOString().slice(0, 10),
      ),
    ).toEqual(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"]);
  });
});

describe("countMondaysCoveredByRanges", () => {
  const octoberStart = "2026-10-01";
  const octoberEnd = "2026-10-31";

  it("returns 0 when there is no employment coverage", () => {
    expect(countMondaysCoveredByRanges(octoberStart, octoberEnd, [])).toBe(0);
  });

  it("counts all Mondays when one range covers the full month", () => {
    expect(
      countMondaysCoveredByRanges(octoberStart, octoberEnd, [
        { startDate: "2026-10-01", endDate: "2026-10-31" },
      ]),
    ).toBe(4);
  });

  it("excludes Hajaar-style unpaid gap Monday (12 Oct)", () => {
    // Covered: 5 Oct (period 1), 19 + 26 Oct (period 2). Gap: 12 Oct.
    expect(
      countMondaysCoveredByRanges(octoberStart, octoberEnd, [
        { startDate: "2026-10-01", endDate: "2026-10-09" },
        { startDate: "2026-10-19", endDate: "2026-10-31" },
      ]),
    ).toBe(3);
  });

  it("excludes Jaden-style unpaid gap Monday (19 Oct)", () => {
    // Covered: 5 + 12 Oct (period 1), 26 Oct (period 2). Gap: 19 Oct.
    expect(
      countMondaysCoveredByRanges(octoberStart, octoberEnd, [
        { startDate: "2026-10-01", endDate: "2026-10-16" },
        { startDate: "2026-10-26", endDate: "2026-10-31" },
      ]),
    ).toBe(3);
  });
});
