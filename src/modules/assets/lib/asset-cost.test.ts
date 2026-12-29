import { describe, expect, it } from "vitest";

import { assetCost, type CostInput } from "./asset-cost";

const visit = (kind: string, performedOn: string, cost: number | null) => ({ kind, performedOn, cost });
const input = (over: Partial<CostInput> = {}): CostInput => ({ purchase: 1000, estimated: false, visits: [], supplies: null, start: "2024-12-29", until: "2026-12-29", inUse: true, ...over });

describe("what an asset has cost", () => {
  it("adds up price, repairs, service and supplies", () => {
    const c = assetCost(input({ visits: [visit("REPAIR", "2026-01-01", 100.1), visit("SERVICE", "2026-02-01", 50), visit("REPAIR", "2026-03-01", null)], supplies: 849.9 }));
    expect(c).toMatchObject({ repairs: 100.1, service: 50, supplies: 849.9, total: 2000, replace: null });
    expect(c.perYear).toBeCloseTo(1000, -1);
  });
  it("gives no yearly figure without a price or a full year", () => {
    expect(assetCost(input({ purchase: null, supplies: 5 }))).toMatchObject({ total: 5, perYear: null });
    expect(assetCost(input({ start: "2026-06-01" })).perYear).toBeNull();
    expect(assetCost(input({ purchase: null })).total).toBeNull();
  });
  it("says when replacing may be cheaper", () => {
    expect(assetCost(input({ visits: [visit("REPAIR", "2026-06-01", 500)] })).replace).toContain("50% of its price");
    expect(assetCost(input({ visits: [visit("REPAIR", "2025-02-01", 700), visit("REPAIR", "2025-06-01", 300)] })).replace).toContain("as much as it did");
    // Service is expected; a retired asset needs no advice; nor does one with no price.
    expect(assetCost(input({ visits: [visit("SERVICE", "2026-06-01", 900)] })).replace).toBeNull();
    expect(assetCost(input({ inUse: false, visits: [visit("REPAIR", "2026-06-01", 900)] })).replace).toBeNull();
    expect(assetCost(input({ purchase: 0, visits: [visit("REPAIR", "2026-06-01", 900)] })).replace).toBeNull();
  });
});
