import { describe, expect, it } from "vitest";

import {
  awayInWeek,
  daysFrom,
  daysWords,
  headcountGraph,
  leaveWaitingGraph,
  leaveWeekGraph,
  payrollGraph,
  shortPeriodName,
  timelineGraph,
} from "@/src/core/dashboard/number-graphs";

describe("active people", () => {
  const months = [
    { label: "Oct", value: 11 },
    { label: "Nov", value: 10 },
    { label: "Dec", value: 13 },
  ];

  it("steps up and down by the people who joined and left", () => {
    const graph = headcountGraph(months, 0)!;
    expect(graph.points.map((point) => point.change)).toEqual([0, -1, 3]);
    expect(graph.spots.map((spot) => spot.note)).toEqual([
      "At the end of Oct.",
      "At the end of Nov, 1 fewer.",
      "On staff today, 3 more.",
    ]);
    expect(graph.words).toBe("Staff at the end of each month: Oct 11, Nov 10, Dec 13");
  });

  it("explains a figure above the graph: somebody has not started", () => {
    expect(headcountGraph(months, 1)!.spots.at(-1)!.note).toBe("On staff today, 3 more. 1 person starts later.");
  });

  it("keeps one person more in 500 a small step, and the line on the card", () => {
    const [before, after] = headcountGraph([{ label: "Nov", value: 500 }, { label: "Dec", value: 501 }], 0)!.points;
    expect(after!.level - before!.level).toBeLessThan(0.02);
    for (const point of headcountGraph([{ label: "Nov", value: 1 }, { label: "Dec", value: 900 }], 0)!.points) {
      expect(point.level).toBeGreaterThan(0);
      expect(point.level).toBeLessThan(1);
    }
  });

  it("draws nothing without staff or without a second month", () => {
    expect(headcountGraph([{ label: "Dec", value: 4 }], 0)).toBeNull();
    expect(headcountGraph([{ label: "Nov", value: 0 }, { label: "Dec", value: 0 }], 0)).toBeNull();
  });
});

describe("latest pay run", () => {
  const posted = [
    { label: "October 2026", month: "Oct", gross: 200_000 },
    { label: "November 2026", month: "Nov", gross: 250_000 },
    { label: "December 2026", month: "Dec", gross: 240_000 },
  ];

  it("shows the last periods, the first still compared with the one before it", () => {
    const graph = payrollGraph(posted, 2)!;
    expect(graph.bars.map((bar) => [bar.label, bar.share, bar.amount])).toEqual([
      ["Nov", 1, "250K"],
      ["Dec", 0.96, "240K"],
    ]);
    expect(graph.spots[0]).toEqual({ value: "Nov 2026", note: "Gross TT$250.0K, up 25.0% on October 2026." });
    expect(payrollGraph(posted, 6)!.spots[0]!.note).toBe("Gross TT$200.0K.");
  });

  it("draws nothing for one period", () => {
    expect(payrollGraph(posted.slice(0, 1), 6)).toBeNull();
    expect(payrollGraph([], 6)).toBeNull();
  });

  it("shortens only a month and a year", () => {
    expect(shortPeriodName("December 2026")).toBe("Dec 2026");
    expect(shortPeriodName("May 2026")).toBe("May 2026");
    expect(shortPeriodName("December bonus 2026")).toBe("December bonus 2026");
    expect(shortPeriodName("Fortnight 26, 2026")).toBe("Fortnight 26, 2026");
  });
});

describe("on leave", () => {
  const leave = [
    { employeeId: "a", name: "Ann", startDate: "2026-12-23", endDate: "2026-12-28", leaveType: "Vacation Leave", colour: "vacation" },
    { employeeId: "a", name: "Ann", startDate: "2026-12-23", endDate: "2026-12-23", leaveType: "Vacation Leave", colour: "vacation" },
    { employeeId: "b", name: "Ben", startDate: "2026-12-26", endDate: "2026-12-26", leaveType: "Sick Leave", colour: "sick" },
    { employeeId: "c", name: "Cy", startDate: "2027-01-11", endDate: "2027-01-15", leaveType: "Vacation Leave", colour: "vacation" },
  ];

  it("counts each person once a day, weekends too", () => {
    const graph = leaveWeekGraph(leave, "2026-12-21", "2026-12-26");
    expect(graph.days.map((day) => day.count)).toEqual([0, 0, 1, 1, 1, 2, 1]);
    expect(graph.days.map((day) => day.when)).toEqual(["past", "past", "past", "past", "past", "today", "later"]);
    expect(graph.spots[0]).toEqual({ value: "0", note: "Monday: nobody away." });
    expect(graph.spots[5]).toEqual({ value: "2", note: "Today: Ben and Ann. Sick Leave and Vacation Leave." });
    expect(graph.days[5]!.colours).toEqual(["sick", "vacation"]);
  });

  it("leaves later weeks out of this week", () => {
    expect(awayInWeek(leave, "2026-12-21")).toBe(2);
  });

  it("shows three people waiting and counts the rest", () => {
    const row = (name: string) => ({ employeeId: name, name, when: "4 Jan", detail: "Vacation Leave" });
    const graph = leaveWaitingGraph(["Ann", "Ben", "Cy", "Di"].map(row), 12)!;
    expect(graph.people).toHaveLength(3);
    expect(graph.more).toBe(9);
    expect(graph.spots[1]).toEqual({ value: "12", note: "Ben, 4 Jan. Vacation Leave." });
    expect(leaveWaitingGraph([row("Ann")], 1)!.more).toBe(0);
    expect(leaveWaitingGraph([], 0)).toBeNull();
  });
});

describe("probation and contracts", () => {
  const draw = (rows: [string, number][]) =>
    timelineGraph({
      rows: rows.map(([name, days]) => ({ name, days })),
      soonDays: 30,
      what: "Probations",
      ending: "probation ends",
      late: "waiting for a decision",
    });

  it("puts late people before today, and close dates in a stack", () => {
    const graph = draw([["Cy", 5], ["Ann", -18], ["Ben", -11], ["Di", 2], ["Eve", 71]])!;
    expect(graph.today).toBeGreaterThan(0);
    expect(graph.dots.map((dot) => [dot.state, dot.row])).toEqual([
      ["late", 0],
      ["late", 1],
      ["soon", 0],
      ["soon", 1],
      ["later", 0],
    ]);
    expect(graph.dots[0]!.at).toBeLessThan(graph.today);
    expect(graph.spots[0]).toEqual({ value: "18 days late", note: "Ann: waiting for a decision.", tone: "danger" });
    expect(graph.spots[2]).toEqual({ value: "2 days left", note: "Di: probation ends.", tone: "warning" });
    expect(graph.spots[4]!.tone).toBe("default");
  });

  it("starts at today when nobody is late, and stops at 90 days", () => {
    const graph = draw([["Ann", 0], ["Ben", 90], ["Cy", 91]])!;
    expect(graph.today).toBe(0);
    expect(graph.dots.map((dot) => dot.at)).toEqual([0, 1]);
    expect(draw([["Cy", 91]])).toBeNull();
    expect(draw([])).toBeNull();
  });

  it("counts people on a dot once a stack is full, and loses nobody", () => {
    const graph = draw(Array.from({ length: 9 }, (_, index) => [`P${index}`, 63]))!;
    expect(graph.dots.map((dot) => dot.row)).toEqual([0, 1, 2, 3]);
    expect(graph.dots.reduce((sum, dot) => sum + dot.count, 0)).toBe(9);
    expect(graph.spots[3]!.note).toBe("P3, P4 and 4 more: probation ends.");
  });

  it("keeps very late people at the edge", () => {
    const graph = draw([["Ann", -200], ["Ben", -1]])!;
    expect(graph.dots[0]!.at).toBe(0);
    expect(graph.spots[0]!.value).toBe("200 days late");
  });

  it("says the days in words", () => {
    expect([daysWords(-1), daysWords(0), daysWords(1)]).toEqual(["1 day late", "Today", "1 day left"]);
    expect(daysFrom("2026-12-26", "2027-01-14")).toBe(19);
  });
});
