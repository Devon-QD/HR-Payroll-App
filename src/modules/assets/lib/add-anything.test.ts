import { describe, expect, it } from "vitest";

import { equipmentRows, readSerials, searchAdd, shelfAfter, type AddChoice, type EquipmentChoice, type ItemChoice } from "./add-anything";

const base = { register: null, registerId: null };
const chairs: EquipmentChoice = { ...base, key: "k:1", type: "equipment", id: "1", name: "Office chairs", kind: "Furniture › Office chairs", make: "", model: "" };
const dell: EquipmentChoice = { ...base, key: "m:1", type: "equipment", id: "2", name: "DELL Pro 16", kind: "Laptops", make: "DELL", model: "Pro 16" };
const paper: ItemChoice = {
  ...base, key: "i:1", type: "item", id: "p", name: "A4 copy paper", sku: "PAP-1", barcode: "5012345", kind: "Paper", style: "SELF_SERVE",
  units: [{ id: "ream", name: "Ream", plural: "Reams", factor: 1, whole: true }, { id: "box", name: "Box", plural: "Boxes", factor: 5, whole: true }],
  onHand: { store: 18 }, lastPrice: 38, supplierId: null, needsMore: false,
};
const paperKind: AddChoice = { ...base, key: "s:1", type: "supplies", id: "s", name: "Paper", style: "SELF_SERVE" };
const all = [chairs, dell, paperKind, paper];
const names = (q: string) => searchAdd(all, q).map((one) => one.key);

describe("searchAdd", () => {
  it("finds equipment and supplies in one search, singular or plural", () => {
    expect(names("chair")).toEqual(["k:1"]);
    expect(names("laptops")).toEqual(["m:1"]);
    expect(names("paper")).toEqual(["s:1", "i:1"]);
    expect(names("copy pap")).toEqual(["i:1"]);
    expect(names("  ")).toEqual([]);
    expect(names("fridge")).toEqual([]);
  });
  it("puts a scanned code first", () => {
    expect(names("5012345")).toEqual(["i:1"]);
    expect(names("pap-1")[0]).toBe("i:1");
  });
});

describe("equipmentRows", () => {
  const entry = { make: "", model: "", quantity: "12", serials: "", place: "Main office", cost: "850", supplier: "" };
  it("sends one line for things with no serial number", () => {
    expect(equipmentRows(chairs, entry)).toEqual({ ok: true, count: 12, rows: [{ kind: "Furniture › Office chairs", manufacturer: "", modelName: "Office chairs", purchaseCost: "850", location: "Main office", supplierName: "", quantity: "12" }] });
  });
  it("gives each serial number its own line, and the rest one line", () => {
    const sent = equipmentRows(dell, { ...entry, make: "DELL", model: "Pro 16", quantity: "3", serials: "A1\nB2, " });
    expect(sent.ok && sent.rows.map((row) => [row.serialNumber ?? null, row.quantity ?? null])).toEqual([["A1", null], ["B2", null], [null, "1"]]);
  });
  it("says when the numbers do not agree", () => {
    expect(equipmentRows(dell, { ...entry, quantity: "1", serials: "A\nB" }).ok).toBe(false);
    expect(equipmentRows(dell, { ...entry, quantity: "1.5" }).ok).toBe(false);
  });
});

it("reads serial numbers however they are parted", () => expect(readSerials(" a\n\nb;c\td ")).toEqual(["a", "b", "c", "d"]));

it("says what will be on the shelf, packs counted out", () => {
  expect(shelfAfter(paper, "store", "4", "box")).toEqual({ now: 18, after: 38 });
  expect(shelfAfter(paper, "other", "2", "ream")).toEqual({ now: 0, after: 2 });
  expect(shelfAfter(paper, "store", "", "ream")).toBeNull();
});
