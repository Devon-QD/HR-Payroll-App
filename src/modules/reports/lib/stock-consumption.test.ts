import { describe, expect, it } from "vitest";

import { consumptionGroup, opensAs, parseConsumptionBy, parseConsumptionOnly, parseConsumptionSort, type ConsumptionLine } from "@/src/modules/reports/lib/stock-consumption";

const copier = {
  id: "a1",
  assetNumber: "AST-42",
  manufacturer: "Kyocera ",
  modelName: "TASKalfa 2554ci",
  assetType: "OTHER",
  categoryDefinitionId: "cop",
  categoryDefinition: { name: "Copiers" },
  responsibleDepartment: { id: "fin", name: "Finance" },
};
const base: ConsumptionLine = {
  item: { id: "i1", name: "TK-5230C", sku: "TON-1" },
  colour: "Cyan",
  recipientType: "ASSET",
  recipientText: null,
  recipientEmployee: null,
  recipientDepartment: { id: "leg", name: "Legal" },
  recipientLocation: null,
  recipientAsset: copier,
};
const detail = () => "detail";

describe("consumptionGroup", () => {
  it("groups one issue by machine, type, brand, department and colour", () => {
    expect(consumptionGroup("asset", base, detail)).toEqual(["a1", "AST-42", "detail"]);
    expect(consumptionGroup("type", base, detail)).toEqual(["c:cop", "Copiers", null]);
    expect(consumptionGroup("brand", base, detail)).toEqual(["kyocera", "Kyocera", null]);
    expect(consumptionGroup("department", base, detail)).toEqual(["leg", "Legal", null]);
    expect(consumptionGroup("colour", base, detail)).toEqual(["cyan", "Cyan", null]);
  });
  it("uses the machine's department for older issues that recorded none", () => {
    expect(consumptionGroup("department", { ...base, recipientDepartment: null }, detail)).toEqual(["fin", "Finance", null]);
  });
  it("puts issues to people under one 'Not for a machine' row", () => {
    const toPerson = { ...base, recipientAsset: null, recipientEmployee: { id: "e1", firstName: "Ann", lastName: "Lee", preferredName: null, department: { id: "hr", name: "HR" } }, recipientDepartment: null };
    expect(consumptionGroup("type", toPerson, detail)[1]).toBe("Not for a machine");
    expect(consumptionGroup("department", toPerson, detail)).toEqual(["hr", "HR", null]);
    expect(consumptionGroup("recipient", toPerson, detail)).toEqual(["e:e1", "Ann Lee", "Person"]);
  });
  it("by who received it, the machine comes before its department", () => {
    expect(consumptionGroup("recipient", base, detail)).toEqual(["a:a1", "AST-42", "detail"]);
  });
});

describe("parseConsumptionBy", () => {
  it("falls back to item", () => {
    expect(parseConsumptionBy("brand")).toBe("brand");
    expect(parseConsumptionBy("nonsense")).toBe("item");
    expect(parseConsumptionBy(null)).toBe("item");
  });
});

describe("opening one row", () => {
  it("reads what is opened, keeping a key that has a colon of its own", () => {
    expect(parseConsumptionOnly("recipient:e:e1")).toEqual({ by: "recipient", key: "e:e1" });
    expect(parseConsumptionOnly("asset:a1")).toEqual({ by: "asset", key: "a1" });
    for (const bad of [null, "", "asset", "asset:", ":a1", "nothing:a1"]) expect(parseConsumptionOnly(bad)).toBeNull();
  });
  it("shows who used an item, and what anything else used", () => {
    expect(opensAs("item")).toBe("recipient");
    expect(opensAs("department")).toBe("item");
    expect(parseConsumptionSort("often")).toBe("often");
    expect(parseConsumptionSort("x")).toBeNull();
  });
});
