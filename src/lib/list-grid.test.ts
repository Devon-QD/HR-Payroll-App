import { describe, expect, it } from "vitest";

import { cleanRows, matchHeadings, parsePaste, pickByName, placePaste, readAmount, type ListColumn } from "./list-grid";

const columns: ListColumn[] = [
  { key: "kind", label: "Kind", also: ["category"] },
  { key: "make", label: "Make", also: ["brand"] },
  { key: "serial", label: "Serial number", also: ["serial"] },
];
const shown = columns.map((c) => c.key);

describe("a list pasted from a spreadsheet", () => {
  it("reads tabs, quotes and blank rows", () => {
    expect(parsePaste('Laptops\tDell\r\n\t\r\n"Chair\nblack"\t"5"" thick"\n')).toEqual([["Laptops", "Dell"], ["Chair black", '5" thick']]);
  });
  it("goes where the headings say, after what is there", () => {
    const out = placePaste({ rows: [{ kind: "Desk" }, {}], columns, shown, at: { row: 0, key: "make" }, table: [["Serial", "Colour", "Category"], ["S1", "Red", "Laptops"]] });
    expect(out.rows).toEqual([{ kind: "Desk" }, { serial: "S1", kind: "Laptops" }]);
    expect(out.ignored).toEqual(["Colour"]);
  });
  it("fills from the box pasted into when there are no headings", () => {
    const out = placePaste({ rows: [{}, {}], columns, shown, at: { row: 1, key: "make" }, table: [["HP", "S1", "x"], ["Dell", "S2", "y"]] });
    expect(out.rows).toEqual([{}, { make: "HP", serial: "S1" }, { make: "Dell", serial: "S2" }]);
  });
  it("does not take values for headings", () => {
    expect(matchHeadings(columns, ["Kind", "HP", "S1", "x", "y"])).toBeNull();
  });
  it("stops at the limit and says how many were left", () => {
    const out = placePaste({ rows: [{}], columns, shown, at: { row: 0, key: "kind" }, table: Array.from({ length: 103 }, () => ["Laptops"]) });
    expect([out.rows.length, out.cut]).toEqual([100, 3]);
  });
  it("keeps only known cells as text", () => {
    expect(cleanRows(columns, [{ kind: " A  B ", evil: "x", make: 4 }])).toEqual([{ kind: "A B", make: "", serial: "" }]);
    expect(cleanRows(columns, "x")).toBeNull();
    expect(cleanRows(columns, [])).toBeNull();
  });
  it("finds a choice by name or by path, and never guesses", () => {
    const places = [{ id: "1", label: "Head Office › Store" }, { id: "2", label: "Depot › Store" }, { id: "3", label: "Depot" }];
    expect(pickByName(places, "depot", "place")).toMatchObject({ ok: true, option: { id: "3" } });
    expect(pickByName(places, "store", "place")).toMatchObject({ ok: false });
    expect(pickByName(places, "Depot > Store", "place")).toMatchObject({ ok: true, option: { id: "2" } });
    expect(pickByName(places, "Attic", "place")).toMatchObject({ ok: false, message: 'There is no place called "Attic".' });
  });
  it("reads amounts", () => {
    expect([readAmount("TT$1,250.50"), readAmount("12"), readAmount("12.345"), readAmount("free")]).toEqual(["1250.50", "12", null, null]);
  });
});
