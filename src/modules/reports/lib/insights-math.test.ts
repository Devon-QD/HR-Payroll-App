import { describe, expect, it } from "vitest";

import {
  countByMonth,
  headcountOn,
  lastMonths,
  monthEnd,
  monthLabel,
  sumByMonth,
  topWithOther,
  turnoverPercent,
} from "@/src/modules/reports/lib/insights-math";

describe("insights math", () => {
  it("lists the last months, oldest first, across a year boundary", () => {
    expect(lastMonths(new Date("2026-02-15T00:00:00Z"), 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthEnd("2026-02")).toBe("2026-02-28");
    expect(monthLabel("2026-01", false)).toBe("Jan 26");
    expect(monthLabel("2026-03", false)).toBe("Mar");
    expect(monthLabel("2026-03", true)).toBe("Mar 26");
  });

  it("counts staff employed on a date", () => {
    const people = [
      { hireDate: "2025-01-10", terminationDate: null },
      { hireDate: "2026-03-01", terminationDate: null },
      { hireDate: "2024-05-01", terminationDate: "2026-02-15" },
    ];
    expect(headcountOn(people, "2026-01-31")).toBe(2);
    expect(headcountOn(people, "2026-03-31")).toBe(2);
    expect(headcountOn(people, "2026-02-15")).toBe(1);
  });

  it("buckets counts and sums by month, ignoring other months", () => {
    const months = ["2026-01", "2026-02"];
    expect(countByMonth(["2026-01-05", "2026-01-20", "2026-02-01", "2025-12-31", null], months)).toEqual([2, 1]);
    expect(sumByMonth([{ date: "2026-02-10", value: 10.105 }, { date: "2026-02-11", value: 5 }], months)).toEqual([0, 15.11]);
  });

  it("works out turnover against the average headcount", () => {
    expect(turnoverPercent(2, [20, 20, 20])).toBe(10);
    expect(turnoverPercent(1, [0, 0])).toBe(0);
    expect(turnoverPercent(3, [18, 21])).toBe(15.4);
  });

  it("keeps the top entries and folds the rest into Other", () => {
    const rows = [
      { label: "A", value: 5 },
      { label: "B", value: 9 },
      { label: "C", value: 1 },
      { label: "D", value: 2 },
      { label: "E", value: 0 },
    ];
    expect(topWithOther(rows, 3)).toEqual([
      { label: "B", value: 9 },
      { label: "A", value: 5 },
      { label: "Other", value: 3 },
    ]);
    expect(topWithOther(rows, 5).map((r) => r.label)).toEqual(["B", "A", "D", "C"]);
  });
});
