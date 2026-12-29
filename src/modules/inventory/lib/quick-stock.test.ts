import { describe, expect, it } from "vitest";

import { counterAssetByCode, counterAssetMatches, machineCheck, machinesByItem, neededSoon, quickRecipient, quickSearch, type CounterAsset, type QuickItem, type QuickMachine } from "@/src/modules/inventory/lib/quick-stock";

const item = (id: string, name: string, extra: Partial<QuickItem> = {}): QuickItem => ({
  id,
  name,
  sku: id.toUpperCase(),
  barcode: null,
  brand: null,
  model: null,
  colour: null,
  categoryPath: "Toner",
  packs: [],
  ...extra,
});
const machine = (id: string, assetNumber: string, model: string, fits: string[], extra: Partial<QuickMachine> = {}): QuickMachine => ({
  id,
  assetNumber,
  model,
  manufacturer: model.split(" ")[0],
  categoryName: "Printers",
  place: "Front office",
  holder: null,
  departmentId: "fin",
  fits,
  ...extra,
});

const items = [
  item("k", "HP 230A toner", { model: "W2300A", colour: "Black" }),
  item("c", "HP 230A toner", { model: "W2301A", colour: "Cyan" }),
  item("p", "Copy paper A4", { categoryPath: "Paper" }),
  item("t", "Kyocera TK-5240 toner", { model: "TK-5240K", colour: "Black", barcode: "632983" }),
];
const machines = [
  machine("m1", "AST-000014", "HP Colour LaserJet M454", ["k", "c"]),
  machine("m2", "AST-000020", "HP Colour LaserJet M454", ["k", "c"], { place: "Registry", departmentId: "reg" }),
  machine("m3", "AST-000031", "Kyocera ECOSYS P5026", ["t"]),
];
const people = [{ id: "e1", label: "Kerry-Ann Joseph (E014)", departmentId: "fin" }];
const departments = [
  { id: "fin", label: "Finance" },
  { id: "reg", label: "Registry" },
];
const data = { items, machines, people, departments };

describe("quickSearch", () => {
  it("finds items by model number, colour and every word typed", () => {
    expect(quickSearch("w2301", data).items.map((i) => i.id)).toEqual(["c"]);
    expect(quickSearch("230 cyan", data).items.map((i) => i.id)).toEqual(["c"]);
    expect(quickSearch("632983", data).items.map((i) => i.id)).toEqual(["t"]);
  });
  it("finds machines by asset number or model, with the stock that goes into them", () => {
    const found = quickSearch("m454", data);
    expect(found.machines.map((m) => m.assetNumber)).toEqual(["AST-000014", "AST-000020"]);
    expect(found.items.map((i) => i.id).sort()).toEqual(["c", "k"]);
    expect(quickSearch("000031", data).machines.map((m) => m.id)).toEqual(["m3"]);
  });
  it("finds people and departments", () => {
    expect(quickSearch("kerry", data).people.map((p) => p.id)).toEqual(["e1"]);
    expect(quickSearch("regis", data).departments.map((d) => d.id)).toEqual(["reg"]);
    expect(quickSearch("regis", data).machines.map((m) => m.id)).toEqual(["m2"]);
  });
  it("puts what fits the chosen machine first", () => {
    expect(quickSearch("toner", data, { chosenMachine: machines[2] }).items[0].id).toBe("t");
  });
  it("finds nothing for an empty box", () => {
    expect(quickSearch("  ", data)).toEqual({ items: [], machines: [], people: [], departments: [] });
  });
});

describe("machinesByItem and machineCheck", () => {
  const byItem = machinesByItem(machines);
  it("lists the exact machines each item goes into", () => {
    expect(byItem.get("c")?.map((m) => m.assetNumber)).toEqual(["AST-000014", "AST-000020"]);
    expect(byItem.get("p")).toBeUndefined();
  });
  it("asks for the machine when an item goes into one", () => {
    expect(machineCheck(["c", "p"], byItem, null)).toEqual({ needsMachine: true, notFitting: [] });
    expect(machineCheck(["p"], byItem, null)).toEqual({ needsMachine: false, notFitting: [] });
  });
  it("names lines that don't go into the chosen machine", () => {
    expect(machineCheck(["c", "t", "p"], byItem, machines[0])).toEqual({ needsMachine: false, notFitting: ["t"] });
  });
});

describe("quickRecipient", () => {
  it("records the machine with the person it is for and the department", () => {
    expect(quickRecipient({ machineId: "m1", personId: "e1", departmentId: "fin" })).toEqual({ recipientType: "ASSET", recipientId: "m1", forEmployeeId: "e1", departmentId: "fin" });
  });
  it("falls back to the person, then the department", () => {
    expect(quickRecipient({ machineId: null, personId: "e1", departmentId: "fin" })).toEqual({ recipientType: "EMPLOYEE", recipientId: "e1", forEmployeeId: null, departmentId: "fin" });
    expect(quickRecipient({ machineId: null, personId: null, departmentId: "fin" })).toEqual({ recipientType: "DEPARTMENT", recipientId: null, forEmployeeId: null, departmentId: "fin" });
    expect(quickRecipient({ machineId: null, personId: null, departmentId: null })).toBeNull();
  });
});

describe("why so soon", () => {
  const use = { itemId: "k", targetId: "m1", times: 3, first: "2026-01-01", last: "2026-05-01" };
  it("asks when it is needed in under half the usual time", () => {
    expect(neededSoon(use, "2026-05-10")).toEqual({ days: 9, usual: 60 });
    expect(neededSoon(use, "2026-06-15")).toBeNull();
  });
  it("does not ask before there is a usual, or for things used every few days", () => {
    expect(neededSoon({ ...use, times: 2 }, "2026-05-02")).toBeNull();
    expect(neededSoon({ ...use, first: "2026-04-20" }, "2026-05-02")).toBeNull();
    expect(neededSoon(undefined, "2026-05-02")).toBeNull();
  });
});

describe("equipment at the counter", () => {
  const laptop: CounterAsset = { id: "a", assetNumber: "AST-000007", tag: "T7", serial: "5CD9", label: "Dell Latitude", categoryId: "laptops", categoryName: "Laptops", place: "Store", holderId: null, holder: null, keptForId: null, keptFor: null };
  it("is found by tag, asset number or serial number, and by words", () => {
    expect(counterAssetByCode([laptop], " 5cd9 ")?.id).toBe("a");
    expect(counterAssetByCode([laptop], "t7")?.id).toBe("a");
    expect(counterAssetByCode([laptop], "")).toBeUndefined();
    expect(counterAssetMatches(laptop, ["dell", "laptops"])).toBe(true);
  });
});
