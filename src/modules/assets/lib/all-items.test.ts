import { describe, expect, it } from "vitest";

import { filterSupplies, mixPage, partFor, stockRegisterHref, supplyByCode, type SupplyListItem } from "@/src/modules/assets/lib/all-items";

const supply = (patch: Partial<SupplyListItem>): SupplyListItem => ({
  id: "s1", name: "A4 paper", sku: "SUP-1", barcode: null, brand: null, model: null, categoryId: "paper", categoryPath: "Stationery › Paper", photoFileId: null,
  unit: { name: "Ream", plural: "Reams" }, available: 10, levels: null, stock: "ok" as SupplyListItem["stock"], coming: null, onTheWay: false, suggested: null, places: [{ id: "store", name: "Head Office › Stores" }],
  register: { id: "stationery", code: null, name: "Stationery" }, selfServe: false, ...patch,
});

describe("all items", () => {
  it("shows both kinds until a filter only one of them can answer", () => {
    const both = { equipment: true, supplies: true };
    expect(partFor({}, both)).toBe("all");
    expect(partFor({ query: "paper", location: "store" }, both)).toBe("all");
    expect(partFor({ status: "IN_REPAIR" }, both)).toBe("equipment");
    expect(partFor({ warranty: "90", part: "supplies" }, both)).toBe("equipment");
    expect(partFor({ stock: "out" }, both)).toBe("supplies");
    expect(partFor({ part: "supplies" }, both)).toBe("supplies");
  });

  it("never offers a kind the viewer cannot see", () => {
    expect(partFor({ part: "supplies" }, { equipment: true, supplies: false })).toBe("equipment");
    expect(partFor({ status: "ASSIGNED" }, { equipment: false, supplies: true })).toBe("supplies");
  });

  it("narrows supplies by register, place, kind, level and words", () => {
    const items = [supply({}), supply({ id: "s2", name: "Toner", categoryId: "toner", categoryPath: "Toner", stock: "out", places: [], register: { id: "ict", code: "ICT", name: "ICT" } })];
    const ids = (filters: Parameters<typeof filterSupplies>[1]) => filterSupplies(items, filters).map((item) => item.id);
    expect(ids({})).toEqual(["s1", "s2"]);
    expect(ids({ registerId: "ict" })).toEqual(["s2"]);
    expect(ids({ locationIds: ["store"] })).toEqual(["s1"]);
    expect(ids({ locationNotSet: true })).toEqual(["s2"]);
    expect(ids({ categoryIds: ["paper"] })).toEqual(["s1"]);
    expect(ids({ level: "attention" })).toEqual(["s2"]);
    expect(ids({ query: "head office" })).toEqual(["s1"]);
  });

  it("pages both kinds together by name, and never past the end", () => {
    const equipment = [{ id: "a1", name: "Printer 10" }, { id: "a2", name: "Printer 9" }];
    const first = mixPage(equipment, [{ id: "s1", name: "a4 paper" }], 1, 2);
    expect(first.rows.map((row) => row.id)).toEqual(["s1", "a2"]);
    expect(first).toMatchObject({ total: 3, totalPages: 2 });
    expect(mixPage(equipment, [{ id: "s1", name: "a4 paper" }], 9, 2)).toMatchObject({ page: 2, rows: [{ id: "a1", kind: "asset" }] });
    expect(mixPage([], [], 1, 50)).toMatchObject({ rows: [], total: 0, totalPages: 1 });
  });

  it("opens a supply by its exact code only when one matches", () => {
    const items = [supply({ barcode: "123" }), supply({ id: "s2", sku: "SUP-2", barcode: "999" }), supply({ id: "s3", sku: "SUP-3", barcode: "999" })];
    expect(supplyByCode(items, " sup-2 ")?.id).toBe("s2");
    expect(supplyByCode(items, "123")?.id).toBe("s1");
    expect(supplyByCode(items, "999")).toBeNull();
    expect(supplyByCode(items, "SUP")).toBeNull();
  });

  it("carries old stock links to the same place in the list", () => {
    expect(stockRegisterHref({})).toBe("/assets?part=supplies");
    expect(stockRegisterHref({ status: "attention" })).toBe("/assets?part=supplies&stock=attention");
    expect(stockRegisterHref({ q: "toner", archived: "1", item: "i1" })).toBe("/assets?part=supplies&query=toner&stock=archived&item=i1");
  });
});
