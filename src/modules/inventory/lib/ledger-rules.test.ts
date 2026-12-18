import { describe, expect, it } from "vitest";

import {
  balanceDeltas,
  balanceKey,
  findShortfalls,
  formatNumber,
  lineShapeError,
  reversalOf,
  type BalanceState,
  type LedgerLine,
} from "./ledger-rules";

const line = (over: Partial<LedgerLine>): LedgerLine => ({
  itemId: "toner",
  batchId: null,
  fromLocationId: null,
  toLocationId: null,
  quantity: 1000,
  fromReserved: 0,
  ...over,
});
const K = (loc: string) => balanceKey("toner", loc, null);
const state = (entries: [string, BalanceState][]) => new Map(entries.map(([loc, s]) => [K(loc), s]));

describe("line shapes", () => {
  it("receipts go to a location, issues come from one, transfers need both", () => {
    expect(lineShapeError("RECEIPT", line({ toLocationId: "main" }))).toBeNull();
    expect(lineShapeError("RECEIPT", line({ fromLocationId: "main" }))).not.toBeNull();
    expect(lineShapeError("ISSUE", line({ fromLocationId: "main" }))).toBeNull();
    expect(lineShapeError("TRANSFER", line({ fromLocationId: "main", toLocationId: "main" }))).toMatch(/two different/);
    expect(lineShapeError("TRANSFER", line({ fromLocationId: "main", toLocationId: "ict" }))).toBeNull();
  });
  it("corrections either add or take, never both", () => {
    expect(lineShapeError("ADJUSTMENT", line({ toLocationId: "main" }))).toBeNull();
    expect(lineShapeError("STOCKTAKE", line({ fromLocationId: "main" }))).toBeNull();
    expect(lineShapeError("ADJUSTMENT", line({ fromLocationId: "a", toLocationId: "b" }))).not.toBeNull();
  });
  it("refuses zero quantities and a reserved part larger than the line", () => {
    expect(lineShapeError("ISSUE", line({ fromLocationId: "main", quantity: 0 }))).not.toBeNull();
    expect(lineShapeError("ISSUE", line({ fromLocationId: "main", fromReserved: 2000 }))).not.toBeNull();
  });
});

describe("balance deltas", () => {
  it("a transfer moves stock between two balances", () => {
    const d = balanceDeltas("TRANSFER", [line({ fromLocationId: "main", toLocationId: "ict", quantity: 3000 })]);
    expect(d.get(K("main"))).toMatchObject({ onHand: -3000, reserved: 0 });
    expect(d.get(K("ict"))).toMatchObject({ onHand: 3000, reserved: 0 });
  });
  it("reservations change only the reserved quantity", () => {
    expect(balanceDeltas("RESERVE", [line({ fromLocationId: "main", quantity: 2000 })]).get(K("main"))).toMatchObject({ onHand: 0, reserved: 2000 });
    expect(balanceDeltas("RELEASE", [line({ fromLocationId: "main", quantity: 2000 })]).get(K("main"))).toMatchObject({ onHand: 0, reserved: -2000 });
  });
  it("an issue that uses a reservation lowers both", () => {
    const d = balanceDeltas("ISSUE", [line({ fromLocationId: "main", quantity: 3000, fromReserved: 2000 })]);
    expect(d.get(K("main"))).toMatchObject({ onHand: -3000, reserved: -2000 });
  });
  it("adds up several lines on the same balance", () => {
    const d = balanceDeltas("ISSUE", [line({ fromLocationId: "main" }), line({ fromLocationId: "main", quantity: 2000 })]);
    expect(d.get(K("main"))?.onHand).toBe(-3000);
  });
});

describe("shortfalls (no negative stock, no double issuing)", () => {
  it("allows issuing what is free", () => {
    const d = balanceDeltas("ISSUE", [line({ fromLocationId: "main", quantity: 3000 })]);
    expect(findShortfalls(state([["main", { onHand: 5000, reserved: 2000 }]]), d)).toEqual([]);
  });
  it("refuses taking reserved stock without its reservation", () => {
    const d = balanceDeltas("ISSUE", [line({ fromLocationId: "main", quantity: 4000 })]);
    const [s] = findShortfalls(state([["main", { onHand: 5000, reserved: 2000 }]]), d);
    expect(s).toMatchObject({ reason: "STOCK", available: 3000, wanted: 4000 });
  });
  it("lets a request's own reservation be issued", () => {
    const d = balanceDeltas("ISSUE", [line({ fromLocationId: "main", quantity: 4000, fromReserved: 2000 })]);
    expect(findShortfalls(state([["main", { onHand: 5000, reserved: 2000 }]]), d)).toEqual([]);
  });
  it("refuses going below zero on an empty or unknown balance", () => {
    const d = balanceDeltas("WRITE_OFF", [line({ fromLocationId: "main" })]);
    expect(findShortfalls(new Map(), d)).toEqual([expect.objectContaining({ available: 0, wanted: 1000 })]);
  });
  it("refuses reserving more than is free", () => {
    const d = balanceDeltas("RESERVE", [line({ fromLocationId: "main", quantity: 4000 })]);
    expect(findShortfalls(state([["main", { onHand: 5000, reserved: 2000 }]]), d)).toEqual([expect.objectContaining({ available: 3000, wanted: 4000 })]);
  });
  it("refuses releasing more than is reserved", () => {
    const d = balanceDeltas("RELEASE", [line({ fromLocationId: "main", quantity: 3000 })]);
    expect(findShortfalls(state([["main", { onHand: 5000, reserved: 2000 }]]), d)).toEqual([expect.objectContaining({ reason: "RESERVED" })]);
  });
});

describe("reversals", () => {
  it("mirror a movement so the ledger nets to zero", () => {
    const original = [line({ fromLocationId: "main", toLocationId: "ict", quantity: 3000 })];
    const rev = reversalOf("TRANSFER", original);
    const a = balanceDeltas("TRANSFER", original);
    const b = balanceDeltas(rev.type, rev.lines);
    for (const [key, d] of a) expect(d.onHand + (b.get(key)?.onHand ?? 0)).toBe(0);
  });
  it("give a reservation back when an issue that used one is reversed", () => {
    const original = [line({ fromLocationId: "main", quantity: 3000, fromReserved: 2000 })];
    const rev = reversalOf("ISSUE", original);
    expect(balanceDeltas(rev.type, rev.lines).get(K("main"))).toMatchObject({ onHand: 3000, reserved: 2000 });
  });
  it("turn a reservation into a release", () => {
    expect(reversalOf("RESERVE", [line({ fromLocationId: "main" })]).type).toBe("RELEASE");
  });
});

it("formats document numbers", () => {
  expect(formatNumber("GRN", 2027, 12)).toBe("GRN-2027-00012");
});
