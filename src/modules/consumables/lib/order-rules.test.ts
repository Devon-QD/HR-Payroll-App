import { describe, expect, it } from "vitest";

import { isOrderLate, isOrderStatus, orderTotal } from "./order-rules";

describe("supply order rules", () => {
  it("totals to the cent and ignores lines without a price", () => {
    expect(orderTotal([{ quantity: 3, unitPrice: 0.1 }, { quantity: 2, unitPrice: 412.5 }, { quantity: 4, unitPrice: null }])).toBe(825.3);
    expect(orderTotal([])).toBe(0);
  });

  it("is late only once placed and past its date", () => {
    expect(isOrderLate("ORDERED", "2026-12-17", "2026-12-18")).toBe(true);
    expect(isOrderLate("ORDERED", "2026-12-18", "2026-12-18")).toBe(false);
    expect(isOrderLate("APPROVED", "2026-12-01", "2026-12-18")).toBe(false);
    expect(isOrderLate("ORDERED", null, "2026-12-18")).toBe(false);
  });

  it("knows its statuses", () => {
    expect(isOrderStatus("ORDERED")).toBe(true);
    expect(isOrderStatus("SHIPPED")).toBe(false);
  });
});
