import { describe, expect, it } from "vitest";

import { usesByItem } from "./uses";

const each = { name: "Each", plural: null };
const line = (itemId: string, on: string, ticket = `${itemId}-${on}`, quantity = 1) => ({ itemId, name: itemId.toUpperCase(), unit: each, quantity, ticket, on });

describe("what someone uses", () => {
  it("counts tickets, adds quantities and works out how often", () => {
    const rows = usesByItem([line("toner", "2026-01-01"), line("toner", "2026-01-31", "t2", 2), line("toner", "2026-03-02"), line("mouse", "2026-03-05")]);
    expect(rows).toEqual([
      { itemId: "toner", name: "TONER", unit: each, quantity: 4, times: 3, everyDays: 30, last: "2026-03-02" },
      { itemId: "mouse", name: "MOUSE", unit: each, quantity: 1, times: 1, everyDays: null, last: "2026-03-05" },
    ]);
  });
  it("does not say how often when everything was on one day", () => {
    expect(usesByItem([line("mouse", "2026-03-05", "a"), line("mouse", "2026-03-05", "b")])[0]).toMatchObject({ times: 2, everyDays: null });
  });
});
