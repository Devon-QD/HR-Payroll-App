import { describe, expect, it } from "vitest";

import { hasLeaveListFilters, parseLeaveListFilters, yearsBetween } from "./leave-list-filters";

describe("leave list filters", () => {
  it("reads what the filter row writes", () => {
    const filters = parseLeaveListFilters({ q: " Morgan ", year: "2026", type: "t1", status: "approved", sort: "days", order: "desc", page: "3" });
    expect(filters).toEqual({ q: "Morgan", year: 2026, typeId: "t1", status: "approved", sort: "days", order: "desc", page: 3 });
    expect(hasLeaveListFilters(filters)).toBe(true);
  });

  it("ignores what it does not know", () => {
    const filters = parseLeaveListFilters({ year: "soon", status: "constructor", sort: "salary", page: "-2" });
    expect(filters).toEqual({ q: "", year: null, typeId: null, status: null, sort: null, order: "asc", page: 1 });
    expect(hasLeaveListFilters(filters)).toBe(false);
  });

  it("lists every year between the first and last leave, newest first", () => {
    expect(yearsBetween("2024-11-30", "2027-01-05")).toEqual([2027, 2026, 2025, 2024]);
    expect(yearsBetween(null, null)).toEqual([]);
  });
});
