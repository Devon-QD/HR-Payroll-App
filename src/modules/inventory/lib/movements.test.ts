import { describe, expect, it } from "vitest";

import { lineSign, movementDate, parseMovementLines, weightedAverageCost } from "@/src/modules/inventory/lib/movements";

describe("parseMovementLines", () => {
  it("reads lines and adds the same item and unit together", () => {
    const r = parseMovementLines(
      JSON.stringify([
        { itemId: "a", unitId: "u", quantity: "2" },
        { itemId: "a", unitId: "u", quantity: "1.5" },
        { itemId: "b", unitId: "u", quantity: "1" },
      ]),
      "issue",
    );
    expect(r).toEqual({
      ok: true,
      lines: [
        { itemId: "a", unitId: "u", quantity: 3500, unitCost: null, batchNumber: null, expiresOn: null, batchId: null, reason: null },
        { itemId: "b", unitId: "u", quantity: 1000, unitCost: null, batchNumber: null, expiresOn: null, batchId: null, reason: null },
      ],
    });
  });

  it("keeps cost, batch and expiry only on receipts", () => {
    const line = { itemId: "a", unitId: "u", quantity: "12", unitCost: "1,250.50", batchNumber: " L42 ", expiresOn: "2027-06-30" };
    const received = parseMovementLines([line], "receive");
    expect(received.ok && received.lines[0]).toMatchObject({ unitCost: 1250.5, batchNumber: "L42", expiresOn: "2027-06-30" });
    const issued = parseMovementLines([line], "issue");
    expect(issued.ok && issued.lines[0]).toMatchObject({ unitCost: null, batchNumber: null, expiresOn: null });
  });

  it("refuses empty, zero, too precise and unreadable lines", () => {
    expect(parseMovementLines("[]", "issue")).toMatchObject({ ok: false, message: "Add at least one item." });
    expect(parseMovementLines("{oops", "issue")).toMatchObject({ ok: false });
    expect(parseMovementLines([{ itemId: "a", unitId: "u", quantity: "0" }], "issue")).toMatchObject({ ok: false });
    expect(parseMovementLines([{ itemId: "a", unitId: "u", quantity: "1.0001" }], "issue")).toMatchObject({ ok: false });
    expect(parseMovementLines([{ itemId: "", unitId: "u", quantity: "1" }], "issue")).toMatchObject({ ok: false, message: "Choose an item on every line." });
    expect(parseMovementLines([{ itemId: "a", unitId: "u", quantity: "1", unitCost: "-3" }], "receive")).toMatchObject({ ok: false });
    expect(parseMovementLines([{ itemId: "a", unitId: "u", quantity: "1", expiresOn: "2027-01-01" }], "receive")).toMatchObject({
      ok: false,
      message: "Give the batch or lot number with its expiry date.",
    });
  });
});

describe("weightedAverageCost", () => {
  it("averages receipts by quantity", () => {
    expect(
      weightedAverageCost([
        { sign: 1, quantity: 10, unitCost: 100 },
        { sign: 1, quantity: 10, unitCost: 200 },
      ]),
    ).toBe(150);
  });

  it("issues leave at the average and don't move it", () => {
    expect(
      weightedAverageCost([
        { sign: 1, quantity: 10, unitCost: 100 },
        { sign: -1, quantity: 5, unitCost: null },
        { sign: 1, quantity: 5, unitCost: 200 },
      ]),
    ).toBe(150);
  });

  it("stock in without a cost comes in at the average", () => {
    expect(
      weightedAverageCost([
        { sign: 1, quantity: 4, unitCost: 50 },
        { sign: 1, quantity: 4, unitCost: null },
      ]),
    ).toBe(50);
  });

  it("starts again after running out, and keeps the last cost while empty", () => {
    const lines = [
      { sign: 1 as const, quantity: 2, unitCost: 10 },
      { sign: -1 as const, quantity: 2, unitCost: null },
    ];
    expect(weightedAverageCost(lines)).toBe(10);
    expect(weightedAverageCost([...lines, { sign: 1, quantity: 1, unitCost: 30 }])).toBe(30);
  });

  it("is null when no cost was ever recorded", () => {
    expect(weightedAverageCost([{ sign: 1, quantity: 3, unitCost: null }])).toBeNull();
    expect(weightedAverageCost([])).toBeNull();
  });
});

describe("lineSign", () => {
  it("reads in, out and moves", () => {
    expect(lineSign(null, "x")).toBe(1);
    expect(lineSign("x", null)).toBe(-1);
    expect(lineSign("x", "y")).toBe(0);
  });
});

describe("movementDate", () => {
  const now = new Date("2026-12-18T20:00:00Z"); // 16:00 in Trinidad
  it("uses now for today or blank", () => {
    expect(movementDate(null, now)).toEqual({ ok: true, date: now });
    expect(movementDate("2026-12-18", now)).toEqual({ ok: true, date: now });
  });
  it("puts an earlier day at noon Trinidad time", () => {
    expect(movementDate("2026-12-01", now)).toEqual({ ok: true, date: new Date("2026-12-01T16:00:00Z") });
  });
  it("refuses the future and over a year back", () => {
    expect(movementDate("2026-12-19", now)).toMatchObject({ ok: false });
    expect(movementDate("2025-11-01", now)).toMatchObject({ ok: false });
    expect(movementDate("2026-13-01", now)).toMatchObject({ ok: false });
  });
});
