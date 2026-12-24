import { describe, expect, it } from "vitest";

import { consumptionDetail, inkColour, inkHex, lastsText, paceText, unitWord, type DetailLine } from "@/src/modules/reports/lib/stock-consumption-detail";

const fin = { key: "d1", label: "Finance" };
const hr = { key: "d2", label: "HR" };
const ann = { key: "e1", label: "Ann Lee" };
const printer = { key: "a1", label: "AST-000014 · HP LaserJet" };
const line = (date: string, tx: string, item: string, colour: string | null, qty: number, extra: Partial<DetailLine> = {}): DetailLine => ({
  date,
  transactionId: tx,
  quantity: qty,
  item: { id: item, name: `Toner ${item}`, unit: "each" },
  colour,
  department: fin,
  person: null,
  machine: printer,
  ...extra,
});

const lines: DetailLine[] = [
  line("2026-01-10", "t1", "k", "Black", 2),
  line("2026-01-10", "t1", "c", "Cyan", 1),
  line("2026-02-15", "t2", "k", "Black", 1, { department: hr, person: ann, machine: null }),
  line("2026-03-20", "t3", "k", "Black", 1),
  line("2026-03-25", "t4", "y", "Yellow", 1),
];

describe("consumptionDetail", () => {
  const d = consumptionDetail(lines, { from: "2026-01-01", to: "2026-03-31" }, "2026-12-24", new Map([["k", 6], ["c", 0]]));
  it("adds up units and issues month by month", () => {
    expect(d.months).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(d.monthlyUnits).toEqual([3, 1, 2]);
    expect(d.monthlyIssues).toEqual([1, 1, 2]);
    expect(d.units).toBe(6);
    expect(d.issues).toBe(4);
    expect(d.unit).toBe("units");
    expect(d.days).toBe(90);
    expect(d.everyDays).toBe(23);
    expect(d.perMonth).toBe(2);
  });
  it("ranks colours, departments, people and machines by units, with shares", () => {
    expect(d.byColour.map((r) => [r.label, r.units, r.share])).toEqual([["Black", 4, 66.7], ["Cyan", 1, 16.7], ["Yellow", 1, 16.7]]);
    expect(d.byDepartment.map((r) => [r.label, r.units, r.issues])).toEqual([["Finance", 5, 3], ["HR", 1, 1]]);
    expect(d.byPerson.map((r) => r.label)).toEqual(["Ann Lee"]);
    expect(d.byMachine[0]).toMatchObject({ label: "AST-000014 · HP LaserJet", units: 5, issues: 3 });
  });
  it("gives each item's pace and how long its stock lasts", () => {
    const black = d.items[0]!;
    expect(black).toMatchObject({ id: "k", units: 4, issues: 3, everyDays: 30, lastIssued: "2026-03-20", onHand: 6 });
    expect(black.perMonth).toBe(1.4);
    expect(black.monthsLeft).toBe(4.4);
    const cyan = d.items.find((i) => i.id === "c")!;
    expect(cyan).toMatchObject({ everyDays: null, onHand: 0, monthsLeft: 0 });
    expect(d.items.find((i) => i.id === "y")!.onHand).toBeNull();
  });
  it("runs all time from the first issue to today, at most 24 months", () => {
    const all = consumptionDetail(lines, { from: null, to: null }, "2026-12-24");
    expect(all.months[0]).toBe("2026-01");
    expect(all.months.at(-1)).toBe("2026-12");
    const long = consumptionDetail([line("2020-01-01", "x", "k", null, 1)], { from: null, to: null }, "2026-12-24");
    expect(long.months).toHaveLength(24);
    expect(long.byColour[0]!.label).toBe("No colour recorded");
  });
  it("is empty without lines", () => {
    const none = consumptionDetail([], { from: "2026-01-01", to: "2026-12-24" }, "2026-12-24");
    expect(none).toMatchObject({ units: 0, issues: 0, everyDays: null, unit: null, items: [] });
    expect(none.months).toHaveLength(12);
  });
  it("counts rates over at least a month", () => {
    const today = consumptionDetail([line("2026-12-24", "a", "k", null, 8), line("2026-12-24", "b", "k", null, 1)], { from: null, to: null }, "2026-12-24", new Map([["k", 3]]));
    expect(today.perMonth).toBe(9.1);
    expect(today.everyDays).toBe(15);
    expect(today.items[0]!.monthsLeft).toBe(0.3);
  });
});

describe("helpers", () => {
  it("draws ink colours as themselves", () => {
    expect(inkColour("Magenta")).toBe("#d0237d");
    expect(inkColour("Black")).toBe("var(--foreground)");
    expect(inkHex("Black")).toBe("#1f2328");
    expect(inkColour("Teal")).toBeNull();
  });
  it("says units and how long stock lasts", () => {
    expect(unitWord("each")).toBe("units");
    expect(unitWord("Boxes")).toBe("boxes");
    expect(lastsText(0.3, 3)).toBe("Under a month");
    expect(lastsText(0, 0)).toBe("None left");
    expect(lastsText(4.4, 6)).toBe("4.4 months");
    expect(lastsText(null, null)).toBe("—");
  });
  it("says how often", () => {
    expect(paceText(null, 1)).toBe("once");
    expect(paceText(1, 5)).toBe("every day");
    expect(paceText(9, 3)).toBe("every 9 days");
    expect(paceText(null, 0)).toBe("");
  });
});
