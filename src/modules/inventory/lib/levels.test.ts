import { describe, expect, it } from "vitest";

import { leftLabel, levelsError, quantityLabel, resolveLevels, stockStatus, suggestedOrder, worstStatus, type PolicyRow } from "./levels";

const p = (over: Partial<PolicyRow>): PolicyRow => ({
  categoryId: null,
  itemId: null,
  locationId: null,
  earlyWarnAt: null,
  reorderAt: null,
  criticalAt: null,
  minLevel: null,
  maxLevel: null,
  reorderQuantity: null,
  alertsOn: true,
  ...over,
});
const toner = { id: "toner", categoryChain: ["mono", "printer"] };

describe("resolveLevels", () => {
  it("uses nothing when nothing is set", () => {
    expect(resolveLevels([], toner)).toEqual({ levels: null, source: null });
  });
  it("falls back field by field, most specific first", () => {
    const policies = [
      p({ earlyWarnAt: 10, reorderAt: 6, maxLevel: 30 }),
      p({ categoryId: "printer", reorderAt: 4, criticalAt: 2 }),
      p({ itemId: "toner", reorderAt: 5 }),
    ];
    const { levels, source } = resolveLevels(policies, toner);
    expect(source).toBe("item");
    expect(levels).toMatchObject({ earlyWarnAt: 10, reorderAt: 5, criticalAt: 2, maxLevel: 30 });
  });
  it("a location's own levels win there only", () => {
    const policies = [p({ itemId: "toner", reorderAt: 5 }), p({ itemId: "toner", locationId: "ict", reorderAt: 1 })];
    expect(resolveLevels(policies, toner, "ict").levels?.reorderAt).toBe(1);
    expect(resolveLevels(policies, toner, "main").levels?.reorderAt).toBe(5);
  });
  it("the nearest category wins over its parent", () => {
    const policies = [p({ categoryId: "printer", reorderAt: 4 }), p({ categoryId: "mono", reorderAt: 3 })];
    expect(resolveLevels(policies, toner).levels?.reorderAt).toBe(3);
  });
});

describe("stockStatus", () => {
  const levels = { earlyWarnAt: 10, reorderAt: 6, criticalAt: 2, minLevel: null, maxLevel: 30, reorderQuantity: null, alertsOn: true };
  it("reads each band", () => {
    expect(stockStatus(0, levels)).toBe("out");
    expect(stockStatus(2, levels)).toBe("critical");
    expect(stockStatus(6, levels)).toBe("reorder");
    expect(stockStatus(9, levels)).toBe("early");
    expect(stockStatus(20, levels)).toBe("ok");
    expect(stockStatus(31, levels)).toBe("over");
  });
  it("without levels, only empty or not", () => {
    expect(stockStatus(0, null)).toBe("out");
    expect(stockStatus(5, null)).toBe("untracked");
  });
  it("picks the worst of several", () => {
    expect(worstStatus(["ok", "reorder", "early"])).toBe("reorder");
  });
});

it("suggests ordering up to the maximum", () => {
  const levels = { earlyWarnAt: null, reorderAt: 6, criticalAt: null, minLevel: null, maxLevel: 30, reorderQuantity: 12, alertsOn: true };
  expect(suggestedOrder(5, levels)).toBe(25);
  expect(suggestedOrder(7, levels)).toBeNull();
  expect(suggestedOrder(5, { ...levels, maxLevel: null })).toBe(12);
});

it("checks levels are in order", () => {
  expect(levelsError({ earlyWarnAt: 10, reorderAt: 6, criticalAt: 2, maxLevel: 30, minLevel: null })).toBeNull();
  expect(levelsError({ earlyWarnAt: 5, reorderAt: 6, criticalAt: null, maxLevel: null, minLevel: null })).toMatch(/early warning/);
  expect(levelsError({ earlyWarnAt: null, reorderAt: 6, criticalAt: 8, maxLevel: null, minLevel: null })).toMatch(/critical/);
  expect(levelsError({ earlyWarnAt: null, reorderAt: 30, criticalAt: null, maxLevel: 30, minLevel: null })).toMatch(/maximum/);
  expect(levelsError({ earlyWarnAt: -1, reorderAt: null, criticalAt: null, maxLevel: null, minLevel: null })).toMatch(/negative/);
});

it("labels quantities with their unit", () => {
  expect(quantityLabel(1, { name: "Ream", plural: "Reams" })).toBe("1 ream");
  expect(quantityLabel(12, { name: "Each" })).toBe("12 each");
  expect(leftLabel(9, { name: "Each" })).toBe("9 left");
  expect(leftLabel(3, { name: "Ream", plural: "Reams" })).toBe("3 reams left");
  expect(leftLabel(0, { name: "Each" })).toBe("None left");
  expect(quantityLabel(2.5, { name: "Litre", plural: "Litres" })).toBe("2.5 litres");
});
