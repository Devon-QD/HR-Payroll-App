import { describe, expect, it } from "vitest";

import { comingOf, leftOf, onOrderText, shareArrivals } from "./on-order";

const line = (id: string, ordered: number, arrived = 0, over = {}) => ({ id, itemId: "paper", ordered, arrived, closed: false, ...over });
const ream = { name: "Ream", plural: "Reams" };

describe("what is on order", () => {
  it("knows what is still to come", () => {
    expect(leftOf(line("a", 10, 4))).toBe(6);
    expect(leftOf(line("a", 10, 12))).toBe(0);
    expect(leftOf(line("a", 10, 4, { closed: true }))).toBe(0);
    expect(leftOf(line("a", 0.3, 0.1))).toBe(0.2);
  });
  it("says approved and waiting apart", () => {
    const o = { approved: 10, waiting: 5, orders: [] };
    expect(comingOf(o)).toBe(15);
    expect(onOrderText(o, ream)).toBe("10 reams on order · 5 reams waiting for approval");
    expect(onOrderText(null, ream)).toBeNull();
  });
  it("shares a delivery over the lines, extras on the last", () => {
    const lines = [line("a", 10, 8), line("b", 5)];
    expect(shareArrivals([{ itemId: "paper", quantity: 4 }], lines)).toEqual([{ lineId: "a", quantity: 2 }, { lineId: "b", quantity: 2 }]);
    expect(shareArrivals([{ itemId: "paper", quantity: 9 }], lines)).toEqual([{ lineId: "a", quantity: 2 }, { lineId: "b", quantity: 7 }]);
  });
  it("leaves out what was not ordered", () => {
    expect(shareArrivals([{ itemId: "pens", quantity: 4 }], [line("a", 10)])).toEqual([]);
  });
});
