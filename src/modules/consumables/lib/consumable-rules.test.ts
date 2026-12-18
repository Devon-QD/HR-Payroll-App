import { describe, expect, it } from "vitest";

import {
  averageCost,
  coverLabel,
  daysOfCover,
  fitMatches,
  levelBar,
  needsReorder,
  parseMoney,
  parseWhole,
  quantityLabel,
  remainingByReceipt,
  stockStatus,
  suggestLevels,
  suggestedOrderQty,
  swapYield,
  type StockLevels,
} from "./consumable-rules";

const levels = (over: Partial<StockLevels> = {}): StockLevels => ({
  lowLevel: 2,
  reorderPoint: 3,
  maxLevel: 10,
  reorderMode: "UP_TO_MAX",
  reorderQty: null,
  alertsOn: true,
  ...over,
});

describe("stockStatus", () => {
  it("is out at zero whatever the levels", () => {
    expect(stockStatus(0, levels())).toBe("out");
    expect(stockStatus(0, null)).toBe("out");
    expect(stockStatus(-1, levels())).toBe("out");
  });
  it("is low at or below the low level", () => {
    expect(stockStatus(2, levels())).toBe("low");
    expect(stockStatus(1, levels())).toBe("low");
  });
  it("is reorder between low and the reorder point", () => {
    expect(stockStatus(3, levels())).toBe("reorder");
  });
  it("is ok above the reorder point and over above the maximum", () => {
    expect(stockStatus(4, levels())).toBe("ok");
    expect(stockStatus(10, levels())).toBe("ok");
    expect(stockStatus(11, levels())).toBe("over");
  });
  it("is untracked when no levels are set", () => {
    expect(stockStatus(5, null)).toBe("untracked");
    expect(stockStatus(5, levels({ lowLevel: 0, reorderPoint: 0, maxLevel: 0 }))).toBe("untracked");
  });
  it("never says over without a maximum", () => {
    expect(stockStatus(500, levels({ maxLevel: 0 }))).toBe("ok");
  });
});

describe("needsReorder", () => {
  it("counts what is already on order", () => {
    expect(needsReorder(1, 0, levels())).toBe(true);
    expect(needsReorder(1, 5, levels())).toBe(false);
  });
  it("uses the low level when it is above the reorder point", () => {
    expect(needsReorder(4, 0, levels({ lowLevel: 5, reorderPoint: 3 }))).toBe(true);
  });
  it("without levels, only when nothing is left or coming", () => {
    expect(needsReorder(0, 0, null)).toBe(true);
    expect(needsReorder(0, 2, null)).toBe(false);
  });
});

describe("suggestedOrderQty", () => {
  it("orders up to the maximum less on hand and on order", () => {
    expect(suggestedOrderQty(0, 0, levels())).toBe(10);
    expect(suggestedOrderQty(2, 3, levels())).toBe(5);
  });
  it("orders the fixed amount in fixed mode", () => {
    expect(suggestedOrderQty(0, 0, levels({ reorderMode: "FIXED", reorderQty: 24 }))).toBe(24);
  });
  it("rounds up to whole purchase packs", () => {
    expect(suggestedOrderQty(3, 0, levels({ maxLevel: 20 }), 10)).toBe(20);
    expect(suggestedOrderQty(12, 0, levels({ maxLevel: 20 }), 10)).toBe(10);
  });
  it("orders nothing when already at or above the target", () => {
    expect(suggestedOrderQty(10, 0, levels())).toBe(0);
    expect(suggestedOrderQty(4, 8, levels())).toBe(0);
  });
  it("with no maximum, brings stock back above the reorder point", () => {
    expect(suggestedOrderQty(1, 0, levels({ maxLevel: 0 }))).toBe(3);
  });
});

describe("levelBar", () => {
  it("places markers against the maximum", () => {
    const bar = levelBar(5, levels());
    expect(bar.fill).toBe(0.5);
    expect(bar.low).toBe(0.2);
    expect(bar.reorder).toBe(0.3);
  });
  it("caps the fill at the end of the bar", () => {
    expect(levelBar(30, levels()).fill).toBe(1);
  });
});

describe("daysOfCover", () => {
  it("is null with no recent use", () => {
    expect(daysOfCover(5, 0)).toBeNull();
    expect(coverLabel(null)).toBe("No recent use");
  });
  it("divides stock by the daily pace", () => {
    expect(daysOfCover(9, 90, 90)).toBe(9);
    expect(daysOfCover(0, 90, 90)).toBe(0);
  });
  it("labels in days, weeks or months", () => {
    expect(coverLabel(6)).toBe("~6 days");
    expect(coverLabel(21)).toBe("~3 weeks");
    expect(coverLabel(120)).toBe("~4 months");
  });
});

describe("suggestLevels", () => {
  it("covers lead time, then a week, then a month", () => {
    expect(suggestLevels(90, 90, 7)).toEqual({ lowLevel: 7, reorderPoint: 14, maxLevel: 44 });
  });
  it("keeps the three levels in order for slow items", () => {
    const s = suggestLevels(1, 90, 7)!;
    expect(s.lowLevel).toBeLessThan(s.reorderPoint);
    expect(s.reorderPoint).toBeLessThan(s.maxLevel);
  });
  it("has nothing to suggest without use", () => {
    expect(suggestLevels(0, 90, 7)).toBeNull();
  });
});

describe("swapYield", () => {
  it("flags a cartridge swapped under the early share", () => {
    expect(swapYield(46_102, 47_142, 2_100)).toMatchObject({ pages: 1_040, early: true });
  });
  it("does not flag a normal swap", () => {
    expect(swapYield(46_602, 48_912, 2_400)).toMatchObject({ pages: 2_310, early: false });
  });
  it("needs both readings, and a sane order", () => {
    expect(swapYield(null, 100, 2_000)).toBeNull();
    expect(swapYield(500, 100, 2_000)).toBeNull();
  });
  it("without a rated yield, gives pages only", () => {
    expect(swapYield(100, 600, null)).toEqual({ pages: 500, share: null, early: false });
  });
});

describe("remainingByReceipt", () => {
  const receipts = [
    { quantity: 10, expiresOn: "2027-03-01", occurredAt: "2026-10-01", unitCost: 5 },
    { quantity: 10, expiresOn: "2027-09-01", occurredAt: "2026-12-01", unitCost: 6 },
  ];
  it("assumes the soonest expiry went out first", () => {
    expect(remainingByReceipt(receipts, 12).map((r) => [r.expiresOn, r.left])).toEqual([
      ["2027-03-01", 2],
      ["2027-09-01", 10],
    ]);
  });
  it("returns nothing when the shelf is empty", () => {
    expect(remainingByReceipt(receipts, 0)).toEqual([]);
  });
});

describe("averageCost", () => {
  it("weights priced receipts by quantity", () => {
    expect(averageCost([{ quantity: 4, unitCost: 10 }, { quantity: 1, unitCost: 15 }, { quantity: 3, unitCost: null }])).toBe(11);
  });
  it("is null with no prices", () => {
    expect(averageCost([{ quantity: 4, unitCost: null }])).toBeNull();
  });
});

describe("fitMatches", () => {
  const printer = { id: "a1", manufacturer: "HP", modelName: "Color LaserJet  M479" };
  it("matches by model, ignoring case and spacing", () => {
    expect(fitMatches({ assetId: null, manufacturer: null, modelName: "color laserjet m479" }, printer)).toBe(true);
  });
  it("checks the make when both have one", () => {
    expect(fitMatches({ assetId: null, manufacturer: "Canon", modelName: "Color LaserJet M479" }, printer)).toBe(false);
  });
  it("matches one machine by id only", () => {
    expect(fitMatches({ assetId: "a1", manufacturer: null, modelName: null }, printer)).toBe(true);
    expect(fitMatches({ assetId: "a2", manufacturer: null, modelName: "Color LaserJet M479" }, printer)).toBe(false);
  });
});

describe("form parsing", () => {
  it("reads whole numbers within bounds", () => {
    expect(parseWhole("1,200")).toBe(1200);
    expect(parseWhole("")).toBeNull();
    expect(parseWhole("2.5")).toBeNull();
    expect(parseWhole("-1")).toBeNull();
    expect(parseWhole("0", { min: 1 })).toBeNull();
  });
  it("reads money to two places", () => {
    expect(parseMoney("$1,234.567")).toBe(1234.57);
    expect(parseMoney("abc")).toBeNull();
  });
  it("labels quantities with plural units", () => {
    expect(quantityLabel(3, "ream")).toBe("3 reams");
    expect(quantityLabel(1, "box")).toBe("1 box");
    expect(quantityLabel(2, "box")).toBe("2 boxes");
    expect(quantityLabel(4, "each")).toBe("4");
  });
});
