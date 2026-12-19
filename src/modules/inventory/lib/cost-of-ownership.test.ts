import { describe, expect, it } from "vitest";

import { averageDaysBetween, consumableSpend, costOfOwnership, intervalLabel } from "./cost-of-ownership";

const d = (s: string) => new Date(`${s}T12:00:00Z`);

describe("cost of ownership", () => {
  it("averages the days between issues, counting one day once", () => {
    expect(averageDaysBetween([d("2026-01-01")])).toBeNull();
    expect(averageDaysBetween([d("2026-03-01"), d("2026-01-01"), d("2026-01-01"), d("2026-02-01")])).toBe(30);
    expect(intervalLabel(30)).toBe("about every 4 weeks");
    expect(intervalLabel(90)).toBe("about every 3 months");
    expect(intervalLabel(5)).toBe("about every 5 days");
  });

  it("sums known costs and counts the issues without one", () => {
    const spend = consumableSpend([
      { quantity: 2, unitCost: 450.5, at: d("2026-02-01") },
      { quantity: 1, unitCost: null, at: d("2026-01-15") },
    ]);
    expect(spend).toEqual({ total: 901, issues: 2, uncosted: 1, since: d("2026-01-15") });
    expect(costOfOwnership(5000, spend)).toBe(5901);
  });

  it("is unknown when neither purchase nor any consumable cost is known", () => {
    expect(costOfOwnership(null, consumableSpend([{ quantity: 1, unitCost: null, at: d("2026-01-01") }]))).toBeNull();
    expect(costOfOwnership(null, consumableSpend([]))).toBeNull();
    expect(costOfOwnership(1200, consumableSpend([]))).toBe(1200);
    expect(costOfOwnership(1200, consumableSpend([]), 350.5)).toBe(1550.5);
    expect(costOfOwnership(null, consumableSpend([]), 80)).toBe(80);
  });
});
