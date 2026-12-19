import { describe, expect, it } from "vitest";

import { inRange, parseSpendingPeriod, spendingRange, spendingTotal } from "./resource-spending";

describe("resource spending periods", () => {
  it("reads the period, defaulting to this year", () => {
    expect(parseSpendingPeriod("all")).toBe("all");
    expect(parseSpendingPeriod("nonsense")).toBe("this-year");
    expect(parseSpendingPeriod(undefined)).toBe("this-year");
  });

  it("turns each period into dates", () => {
    expect(spendingRange("this-year", "2026-12-19")).toEqual({ from: "2026-01-01", to: "2026-12-19" });
    expect(spendingRange("last-year", "2026-12-19")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(spendingRange("12-months", "2026-12-19")).toEqual({ from: "2025-12-20", to: "2026-12-19" });
    expect(spendingRange("all", "2026-12-19")).toEqual({ from: null, to: null });
  });

  it("includes both ends, and leaves undated amounts out of dated periods", () => {
    const r = { from: "2026-01-01", to: "2026-12-19" };
    expect(inRange("2026-01-01", r)).toBe(true);
    expect(inRange("2026-12-20", r)).toBe(false);
    expect(inRange(null, r)).toBe(false);
    expect(inRange("1999-05-01", { from: null, to: null })).toBe(true);
    expect(spendingTotal({ acquisition: 1000.1, maintenance: 0.2, consumables: null })).toBe(1000.3);
  });
});
