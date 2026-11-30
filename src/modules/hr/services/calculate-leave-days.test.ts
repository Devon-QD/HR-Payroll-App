import { describe, expect, it } from "vitest";

import {
  countChargeableLeaveDays,
  countWorkingDaysInclusive,
} from "@/src/modules/hr/lib/leave-day-math";
import { calculateLeaveDays } from "@/src/modules/hr/services/calculate-leave-days";

describe("leave working-day counting with holidays", () => {
  it("excludes weekends and organization holidays", () => {
    expect(
      countWorkingDaysInclusive("2026-07-13", "2026-07-17", ["2026-07-15"]),
    ).toBe(4);

    expect(
      calculateLeaveDays({
        startDate: new Date("2026-07-13T00:00:00.000Z"),
        endDate: new Date("2026-07-17T00:00:00.000Z"),
        holidayDates: ["2026-07-15"],
      }).requestedQuantity.toString(),
    ).toBe("4");
  });
});

describe("SICK sandwich rule", () => {
  it("charges Fri–Mon sick as 4 (includes weekend)", () => {
    // 2026-04-03 Friday … 2026-04-06 Monday
    expect(
      countChargeableLeaveDays("2026-04-03", "2026-04-06", [], "SICK"),
    ).toBe(4);

    expect(
      calculateLeaveDays({
        startDate: new Date("2026-04-03T00:00:00.000Z"),
        endDate: new Date("2026-04-06T00:00:00.000Z"),
        category: "SICK",
      }).requestedQuantity.toString(),
    ).toBe("4");
  });

  it("charges Friday-only sick as 1 (no sandwich)", () => {
    expect(
      countChargeableLeaveDays("2026-04-03", "2026-04-03", [], "SICK"),
    ).toBe(1);

    expect(
      calculateLeaveDays({
        startDate: new Date("2026-04-03T00:00:00.000Z"),
        endDate: new Date("2026-04-03T00:00:00.000Z"),
        category: "SICK",
      }).requestedQuantity.toString(),
    ).toBe("1");
  });

  it("keeps holiday Friday at 0 but still sandwiches Sat/Sun when Mon is in range", () => {
    // Fri holiday + Mon in range → Fri 0, Sat 1, Sun 1, Mon 1 = 3
    expect(
      countChargeableLeaveDays(
        "2026-04-03",
        "2026-04-06",
        ["2026-04-03"],
        "SICK",
      ),
    ).toBe(3);
  });
});

describe("non-SICK categories skip sandwich", () => {
  it("Mon–Fri vacation excludes public holiday", () => {
    expect(
      countWorkingDaysInclusive(
        "2026-07-13",
        "2026-07-17",
        ["2026-07-15"],
        "VACATION",
      ),
    ).toBe(4);

    expect(
      calculateLeaveDays({
        startDate: new Date("2026-07-13T00:00:00.000Z"),
        endDate: new Date("2026-07-17T00:00:00.000Z"),
        holidayDates: ["2026-07-15"],
        category: "VACATION",
      }).requestedQuantity.toString(),
    ).toBe("4");
  });

  it("does not add weekend days for vacation Fri–Mon", () => {
    expect(
      countChargeableLeaveDays("2026-04-03", "2026-04-06", [], "VACATION"),
    ).toBe(2);

    expect(
      calculateLeaveDays({
        startDate: new Date("2026-04-03T00:00:00.000Z"),
        endDate: new Date("2026-04-06T00:00:00.000Z"),
        category: "VACATION",
      }).requestedQuantity.toString(),
    ).toBe("2");
  });

  it("omitted category keeps weekend quantity 0", () => {
    expect(countChargeableLeaveDays("2026-04-03", "2026-04-06")).toBe(2);
    expect(
      calculateLeaveDays({
        startDate: new Date("2026-04-03T00:00:00.000Z"),
        endDate: new Date("2026-04-06T00:00:00.000Z"),
      }).requestedQuantity.toString(),
    ).toBe("2");
  });
});

describe("calculateLeaveDays and client counter agree", () => {
  it("matches for SICK sandwich and VACATION holiday ranges", () => {
    const cases: Array<{
      start: string;
      end: string;
      holidays: string[];
      category?: string;
    }> = [
      {
        start: "2026-04-03",
        end: "2026-04-06",
        holidays: [],
        category: "SICK",
      },
      {
        start: "2026-04-03",
        end: "2026-04-03",
        holidays: [],
        category: "SICK",
      },
      {
        start: "2026-07-13",
        end: "2026-07-17",
        holidays: ["2026-07-15"],
        category: "VACATION",
      },
      {
        start: "2026-04-03",
        end: "2026-04-06",
        holidays: [],
        category: "VACATION",
      },
      { start: "2026-04-03", end: "2026-04-06", holidays: [] },
    ];

    for (const testCase of cases) {
      const client = countChargeableLeaveDays(
        testCase.start,
        testCase.end,
        testCase.holidays,
        testCase.category,
      );
      const server = calculateLeaveDays({
        startDate: new Date(`${testCase.start}T00:00:00.000Z`),
        endDate: new Date(`${testCase.end}T00:00:00.000Z`),
        holidayDates: testCase.holidays,
        category: testCase.category,
      }).requestedQuantity.toNumber();

      expect(server).toBe(client);
    }
  });
});
