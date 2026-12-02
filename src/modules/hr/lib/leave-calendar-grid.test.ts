import { describe, expect, it } from "vitest";

import {
  chunkWeeks,
  endOfWeekSunday,
  layoutWeekSegments,
  monthGridRange,
  resolveCalendarWindow,
  shiftCalendarAnchor,
  startOfWeekMonday,
  weekGridRange,
} from "@/src/modules/hr/lib/leave-calendar-grid";

describe("leave-calendar-grid", () => {
  it("starts weeks on Monday", () => {
    // 2026-11-27 is a Friday
    const start = startOfWeekMonday(new Date("2026-11-27T00:00:00.000Z"));
    expect(start.toISOString().slice(0, 10)).toBe("2026-11-23");
    const end = endOfWeekSunday(new Date("2026-11-27T00:00:00.000Z"));
    expect(end.toISOString().slice(0, 10)).toBe("2026-11-29");
  });

  it("builds a full month grid spanning leading/trailing days", () => {
    const range = monthGridRange(new Date("2026-11-15T00:00:00.000Z"));
    expect(range.from.toISOString().slice(0, 10)).toBe("2026-10-26");
    expect(range.to.toISOString().slice(0, 10)).toBe("2026-12-06");
  });

  it("builds a single week range", () => {
    const range = weekGridRange(new Date("2026-11-27T00:00:00.000Z"));
    expect(range.from.toISOString().slice(0, 10)).toBe("2026-11-23");
    expect(range.to.toISOString().slice(0, 10)).toBe("2026-11-29");
  });

  it("chunks days into weeks of 7", () => {
    const weeks = chunkWeeks([
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
      "2026-11-30",
    ]);
    expect(weeks).toHaveLength(2);
    expect(weeks[0]).toHaveLength(7);
    expect(weeks[1]).toHaveLength(1);
  });

  it("shifts month and week anchors", () => {
    expect(shiftCalendarAnchor("month", "2026-11-01", 1)).toBe("2026-12-01");
    expect(shiftCalendarAnchor("week", "2026-11-23", -1)).toBe("2026-11-16");
  });

  it("resolves calendar windows", () => {
    const month = resolveCalendarWindow({
      view: "month",
      anchorIso: "2026-11-27",
    });
    expect(month.anchor).toBe("2026-11-01");
    expect(month.from).toBe("2026-10-26");

    const week = resolveCalendarWindow({
      view: "week",
      anchorIso: "2026-11-27",
    });
    expect(week.anchor).toBe("2026-11-23");
    expect(week.to).toBe("2026-11-29");
  });
});

describe("layoutWeekSegments", () => {
  const week = [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ];

  it("clips bars to the week and marks the clipped ends", () => {
    const [segment] = layoutWeekSegments(week, [
      { startDate: "2026-12-03", endDate: "2026-12-08" },
    ]);
    expect(segment).toMatchObject({ startCol: 0, endCol: 1, startsHere: false, endsHere: true });
  });

  it("stacks overlapping bars and reuses free lanes", () => {
    const segments = layoutWeekSegments(week, [
      { startDate: "2026-12-07", endDate: "2026-12-09" },
      { startDate: "2026-12-08", endDate: "2026-12-08" },
      { startDate: "2026-12-11", endDate: "2026-12-12" },
    ]);
    expect(segments.map((s) => [s.startCol, s.lane])).toEqual([
      [0, 0],
      [1, 1],
      [4, 0],
    ]);
  });

  it("skips ranges outside the week", () => {
    expect(
      layoutWeekSegments(week, [{ startDate: "2026-12-14", endDate: "2026-12-20" }]),
    ).toEqual([]);
  });
});
