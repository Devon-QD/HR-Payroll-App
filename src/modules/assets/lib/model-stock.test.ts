import { describe, expect, it } from "vitest";

import { modelStockLine, summarizeModelStock } from "@/src/modules/assets/lib/model-stock";

describe("summarizeModelStock", () => {
  it("counts shelf, deployed and away, and groups the shelf by place", () => {
    const s = summarizeModelStock([
      { status: "AVAILABLE", place: "IT store" },
      { status: "AVAILABLE", place: "IT store" },
      { status: "AVAILABLE", place: "Head Office" },
      { status: "AVAILABLE", place: null },
      { status: "ASSIGNED", place: "Finance" },
      { status: "ASSIGNED", place: null },
      { status: "IN_REPAIR", place: null },
      { status: "AWAITING_CHECK", place: "IT store" },
      { status: "RETIRED", place: "IT store" },
      { status: "LOST", place: null },
    ]);
    expect(s).toEqual({
      inStore: 4,
      deployed: 2,
      away: 2,
      storePlaces: [
        { place: "IT store", count: 2 },
        { place: "Head Office", count: 1 },
        { place: "Not placed", count: 1 },
      ],
    });
    expect(modelStockLine(s)).toBe("4 in store · 2 deployed · 2 in repair or being checked");
  });

  it("leaves out the away part when nothing is away", () => {
    expect(modelStockLine(summarizeModelStock([{ status: "AVAILABLE", place: "A" }]))).toBe("1 in store · 0 deployed");
  });
});
