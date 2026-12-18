import { describe, expect, it } from "vitest";

import { expiringBatches } from "./expiry-rules";

const r = (id: string, quantity: number, occurredAt: string, expiresOn: string | null = null) => ({ id, quantity, occurredAt, expiresOn, unitCost: null });

describe("expiringBatches", () => {
  const receipts = [r("soon", 4, "2026-01-01", "2026-12-20"), r("later", 4, "2026-06-01", "2027-06-01")];
  it("warns on batches still on the shelf inside the window", () => {
    expect(expiringBatches(6, receipts, "2026-12-01", 30).map((b) => [b.id, b.left])).toEqual([["soon", 2]]);
  });
  it("ignores expiring batches that have been used up", () => {
    expect(expiringBatches(4, receipts, "2026-12-01", 30)).toEqual([]);
  });
  it("includes batches already past their date", () => {
    expect(expiringBatches(8, receipts, "2026-12-25", 1).map((b) => b.id)).toEqual(["soon"]);
  });
  it("never warns on undated stock", () => {
    expect(expiringBatches(5, [r("plain", 5, "2026-01-01")], "2026-12-25", 365)).toEqual([]);
  });
});
