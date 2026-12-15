import { describe, expect, it } from "vitest";

import { comingUpLastWeekOffset, comingUpWeek } from "@/src/core/dashboard/spotlight-model";

describe("comingUpWeek", () => {
  const items = [{ date: "2026-12-25" }, { date: "2026-12-25" }, { date: "2026-12-16" }];

  it("lays out Monday to Sunday of today's week with counts", () => {
    const week = comingUpWeek("2026-12-16", 0, items);
    expect(week.map((d) => d.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(week[0]).toMatchObject({ initial: "M", day: 14, isPast: true, isToday: false, count: 0 });
    expect(week[2]).toMatchObject({ isToday: true, isPast: false, count: 1 });
  });

  it("starts the week on Monday when today is a Sunday", () => {
    expect(comingUpWeek("2026-12-20", 0, [])[0].date).toBe("2026-12-14");
  });

  it("moves by whole weeks", () => {
    const week = comingUpWeek("2026-12-16", 1, items);
    expect(week[0].date).toBe("2026-12-21");
    expect(week[4]).toMatchObject({ date: "2026-12-25", count: 2 });
  });
});

describe("comingUpLastWeekOffset", () => {
  it("reaches the week of the last item", () => {
    expect(comingUpLastWeekOffset("2026-12-16", [{ date: "2027-01-12" }])).toBe(4);
  });

  it("stays on this week with nothing later", () => {
    expect(comingUpLastWeekOffset("2026-12-16", [{ date: "2026-12-18" }])).toBe(0);
    expect(comingUpLastWeekOffset("2026-12-16", [])).toBe(0);
  });
});
