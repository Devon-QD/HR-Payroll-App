import { describe, expect, it } from "vitest";

import { brandOptions, colourOf, colourOptions, departmentsWithAssets, equipmentTypeOf, isColourField, issueTargetLabel, matchingAssets, NO_BRAND, typeOptions } from "@/src/modules/inventory/lib/issue-chain";

const assets = [
  { id: "a1", categoryId: "cop", categoryName: "Copiers", assetType: "OTHER", manufacturer: "Kyocera" },
  { id: "a2", categoryId: "cop", categoryName: "Copiers", assetType: "PRINTER", manufacturer: "KYOCERA " },
  { id: "a3", categoryId: "cop", categoryName: "Copiers", assetType: "OTHER", manufacturer: "Canon" },
  { id: "a4", categoryId: null, categoryName: null, assetType: "PRINTER", manufacturer: "HP" },
  { id: "a5", categoryId: null, categoryName: null, assetType: "PRINTER", manufacturer: null },
  { id: "a6", categoryId: "lap", categoryName: "Laptops", assetType: "LAPTOP", manufacturer: "Dell" },
];

describe("equipment type", () => {
  it("uses the category, else the built-in type", () => {
    expect(equipmentTypeOf(assets[0])).toEqual({ key: "c:cop", label: "Copiers" });
    expect(equipmentTypeOf(assets[3])).toEqual({ key: "t:PRINTER", label: "Printer" });
  });
  it("lists only types that have machines, with counts", () => {
    expect(typeOptions(assets)).toEqual([
      { key: "c:cop", label: "Copiers", count: 3 },
      { key: "c:lap", label: "Laptops", count: 1 },
      { key: "t:PRINTER", label: "Printer", count: 2 },
    ]);
  });
});

describe("brand", () => {
  it("joins spellings and keeps only brands of the type", () => {
    expect(brandOptions(assets, "c:cop")).toEqual([
      { key: "canon", label: "Canon", count: 1 },
      { key: "kyocera", label: "Kyocera", count: 2 },
    ]);
  });
  it("puts no brand last", () => {
    expect(brandOptions(assets, "t:PRINTER").map((o) => o.key)).toEqual(["hp", NO_BRAND]);
  });
});

describe("matchingAssets", () => {
  it("narrows by type, then brand", () => {
    expect(matchingAssets(assets, "c:cop", "").map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(matchingAssets(assets, "c:cop", "kyocera").map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(matchingAssets(assets, "t:PRINTER", NO_BRAND).map((a) => a.id)).toEqual(["a5"]);
    expect(matchingAssets(assets, "", "").length).toBe(6);
  });
});

describe("departmentsWithAssets", () => {
  const departments = [{ id: "d1" }, { id: "d2" }, { id: "d3" }];
  it("keeps only departments with a matching machine, in list order", () => {
    expect(departmentsWithAssets(departments, [{ departmentId: "d3" }, { departmentId: null }, { departmentId: "d1" }]).map((d) => d.id)).toEqual(["d1", "d3"]);
  });
  it("always keeps the department already chosen", () => {
    expect(departmentsWithAssets(departments, [{ departmentId: "d1" }], "d2").map((d) => d.id)).toEqual(["d1", "d2"]);
  });
  it("is empty when no machine has a department", () => {
    expect(departmentsWithAssets(departments, [{ departmentId: null }])).toEqual([]);
  });
});

describe("colour", () => {
  it("recognises a colour field by key or label", () => {
    expect(isColourField({ key: "colour", label: "Shade" })).toBe(true);
    expect(isColourField({ key: "c1", label: "Color" })).toBe(true);
    expect(isColourField({ key: "yield", label: "Page yield" })).toBe(false);
  });
  it("reads the first colour value an item has", () => {
    expect(colourOf({ colour: "", color: "Cyan" }, ["colour", "color"])).toBe("Cyan");
    expect(colourOf({}, ["colour"])).toBeNull();
    expect(colourOf(null, ["colour"])).toBeNull();
  });
  it("lists each colour once", () => {
    expect(colourOptions([{ colour: "Cyan" }, { colour: "cyan" }, { colour: null }, { colour: "Black" }])).toEqual(["Black", "Cyan"]);
  });
});

describe("issueTargetLabel", () => {
  const copier = { assetNumber: "AST-42", description: "Copier", manufacturer: "Kyocera", modelName: "TASKalfa 2554ci" };
  it("shows the machine and the department together", () => {
    expect(issueTargetLabel({ recipientText: null, recipientAsset: copier, recipientDepartment: { name: "Legal" } })).toBe("AST-42 · Kyocera TASKalfa 2554ci · Legal");
  });
  it("reads as before when only one is recorded", () => {
    expect(issueTargetLabel({ recipientText: null, recipientAsset: { ...copier, manufacturer: null, modelName: null } })).toBe("AST-42 · Copier");
    expect(issueTargetLabel({ recipientText: null, recipientDepartment: { name: "Legal" } })).toBe("Legal");
    expect(issueTargetLabel({ recipientText: "Training day" })).toBe("Training day");
    expect(issueTargetLabel({ recipientText: null })).toBeNull();
  });
  it("puts the machine first when it also names the person it is for", () => {
    expect(
      issueTargetLabel({ recipientText: null, recipientAsset: copier, recipientEmployee: { firstName: "Jonathan", lastName: "Ali", preferredName: "Jon" }, recipientDepartment: { name: "Legal" } }),
    ).toBe("AST-42 · Kyocera TASKalfa 2554ci · Jon Ali · Legal");
  });
  it("uses a person's preferred name", () => {
    expect(issueTargetLabel({ recipientText: null, recipientEmployee: { firstName: "Jonathan", lastName: "Ali", preferredName: "Jon" }, recipientDepartment: { name: "ICT" } })).toBe("Jon Ali · ICT");
  });
});
