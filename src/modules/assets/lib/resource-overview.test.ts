import { describe, expect, it } from "vitest";

import { assetsToLookAt, longAgo, overviewSummary, type AssetFigures } from "./resource-overview";

const figures = (over: Partial<AssetFigures> = {}): AssetFigures => ({
  total: 8,
  available: 0,
  inRepair: 0,
  leaving: 0,
  warrantyEnded: 0,
  oldestWarrantyEnd: null,
  warrantyEnding: 0,
  overdueLoans: 0,
  neverCounted: 0,
  ...over,
});

describe("Resources overview", () => {
  it("sums up what waits in the header", () => {
    expect(overviewSummary({ reorder: 2, decide: 1, giveOut: 1 })).toBe("2 items to reorder, 1 request to decide, 1 to give out");
    expect(overviewSummary({ reorder: 0, decide: 0, giveOut: 0 })).toBe("Nothing is waiting for you.");
  });
  it("says how long ago", () => {
    expect([longAgo("2025-12-01", "2026-12-25"), longAgo("2026-09-20", "2026-12-25"), longAgo("2026-12-24", "2026-12-25")]).toEqual(["1 year", "3 months", "1 day"]);
  });
  it("puts repairs that are not back in time near the top, and leads to the list", () => {
    const { rows } = assetsToLookAt(figures({ inRepair: 3, repairsLate: 2 }), "2026-12-25");
    expect(rows.map((r) => [r.id, r.count, r.href])).toEqual([["repairs-late", 2, "#out-for-repair"], ["repair", 3, "/assets?status=IN_REPAIR"]]);
  });
  it("folds what is fine into short lines", () => {
    const { rows, clear } = assetsToLookAt(figures(), "2026-12-25");
    expect(rows).toEqual([]);
    expect(clear.map((c) => c.label)).toEqual(["No overdue loans", "Nothing held by leavers", "Warranties are current", "Nothing in repair", "Every asset has a holder"]);
  });
  it("lists what needs someone, each opening its records", () => {
    const { rows } = assetsToLookAt(figures({ overdueLoans: 1, warrantyEnded: 4, oldestWarrantyEnd: "2025-12-01", neverCounted: 8 }), "2026-12-25");
    expect(rows.map((r) => [r.title, r.count, r.detail, r.href])).toEqual([
      ["Loan is overdue", 1, "Past the day they were due back", "/assets?loan=overdue"],
      ["Warranty has ended", 4, "The oldest ended 1 year ago", "/assets?warranty=expired"],
      ["Never counted", 8, "No verification has been done yet", "/assets/verifications"],
    ]);
  });
});
