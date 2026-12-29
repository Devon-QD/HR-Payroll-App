import { describe, expect, it } from "vitest";

import type { Levels } from "./levels";
import { orderAdvice, statusWithAdvice, unusualMonth, dailyUse, type UseFacts } from "./order-suggestion";

const unit = { name: "Box", plural: "Boxes" };
const today = "2026-12-29";
const months = (n: number, quantity = 10) => Array.from({ length: n }, (_, i) => ({ month: `2026-${String(12 - i).padStart(2, "0")}`, quantity }));
const facts = (over: Partial<UseFacts> = {}): UseFacts => ({ months: months(12), issues: 24, since: "2024-01-01", leadTimeDays: 30, selfServe: false, lastCounted: null, ...over });
const levels = (over: Partial<Levels>): Levels => ({ earlyWarnAt: null, reorderAt: null, criticalAt: null, minLevel: null, maxLevel: null, reorderQuantity: null, alertsOn: true, ...over });
const ask = (available: number, l: Levels | null = null, f = facts()) => orderAdvice({ available, levels: l, facts: f, unit, today });

describe("how much to order", () => {
  it("averages a year, or the time since first use, and needs some history", () => {
    expect(dailyUse(facts(), today)).toBeCloseTo(120 / 365);
    expect(dailyUse(facts({ since: "2026-09-20", months: months(3) }), today)).toBeCloseTo(30 / 100);
    expect(dailyUse(facts({ since: "2026-12-01" }), today)).toBeNull();
    expect(dailyUse(facts({ issues: 1 }), today)).toBeNull();
    expect(dailyUse(facts({ since: null }), today)).toBeNull();
  });

  it("is due when what is left won't last past the delivery, and shows the sum", () => {
    // 120 a year: 44 days (30 to arrive and 14 spare) needs 14.5.
    expect(ask(15)).toBeNull();
    const advice = ask(10)!;
    expect(advice).toMatchObject({ amount: Math.ceil((120 / 365) * 120 - 10), from: "use", countFirst: false });
    expect(advice.why).toEqual(["About 10 a month is used, with 10 boxes left.", "Delivery takes about 30 days.", "30 boxes is enough until about 3 months after it arrives."]);
  });

  it("lets typed levels win, for when and for how much", () => {
    expect(ask(10, levels({ reorderAt: 5, maxLevel: 20 }))).toBeNull();
    expect(ask(4, levels({ reorderAt: 5, maxLevel: 20 }))).toMatchObject({ amount: 16, from: "levels" });
    expect(ask(4, levels({ reorderAt: 5, reorderQuantity: 7 }))).toMatchObject({ amount: 7, from: "levels" });
    // Only a reorder point typed: the amount comes from use.
    expect(ask(4, levels({ reorderAt: 5 }))).toMatchObject({ amount: 36, from: "use" });
  });

  it("says so when there is nothing to work from", () => {
    expect(ask(0, null, facts({ issues: 0, months: [], since: null }))).toMatchObject({ amount: null, why: ["There is not enough history yet to work out an amount."] });
    expect(ask(3, null, facts({ issues: 0, months: [], since: null }))).toBeNull();
    expect(ask(0, null, facts({ leadTimeDays: null }))!.why[1]).toBe("No delivery time is recorded, so 14 days is used.");
  });

  it("asks for a count first when staff just take it and the count is old", () => {
    expect(ask(1, null, facts({ selfServe: true, lastCounted: "2026-09-01" }))).toMatchObject({ countFirst: true });
    expect(ask(1, null, facts({ selfServe: true }))!.why.at(-1)).toMatch(/^This has never been counted/);
    expect(ask(1, null, facts({ selfServe: true, lastCounted: "2026-12-01" }))).toMatchObject({ countFirst: false });
    expect(ask(1, null, facts({ lastCounted: "2020-01-01" }))).toMatchObject({ countFirst: false });
  });

  it("points out an unusual month and still counts it", () => {
    const odd = facts({ months: [{ month: "2026-03", quantity: 60 }, ...months(8, 5)] });
    expect(unusualMonth(odd, today)).toMatchObject({ month: "2026-03", quantity: 60 });
    expect(ask(0, null, odd)!.why[3]).toMatch(/^March 2026 was unusual: 60, against about 3\.6 in other months/);
    expect(unusualMonth(facts(), today)).toBeNull();
  });

  it("puts stock with no reorder point on the list, and leaves typed levels alone", () => {
    const advice = ask(1)!;
    expect(statusWithAdvice("untracked", null, advice)).toBe("reorder");
    expect(statusWithAdvice("out", null, advice)).toBe("out");
    expect(statusWithAdvice("untracked", null, null)).toBe("untracked");
    expect(statusWithAdvice("critical", levels({ reorderAt: 5 }), advice)).toBe("critical");
  });
});

describe("what is already ordered", () => {
  const levels = { earlyWarnAt: null, reorderAt: 5, criticalAt: null, minLevel: null, maxLevel: 20, reorderQuantity: null, alertsOn: true };
  const facts = { months: [], issues: 0, since: null, leadTimeDays: null, selfServe: false, lastCounted: null };
  const unit = { name: "Each", plural: null };
  it("suggests nothing more when enough is coming", () => {
    const advice = orderAdvice({ available: 2, coming: 18, levels, facts, unit, today: "2026-12-29" });
    expect(advice).toMatchObject({ amount: null, onTheWay: true });
  });
  it("takes a small order off the amount", () => {
    const advice = orderAdvice({ available: 2, coming: 2, levels, facts, unit, today: "2026-12-29" });
    expect(advice).toMatchObject({ amount: 16, onTheWay: false });
    expect(advice!.why.join(" ")).toContain("already ordered");
  });
});
