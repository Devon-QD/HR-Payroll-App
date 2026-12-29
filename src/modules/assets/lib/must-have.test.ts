import { describe, expect, it } from "vitest";

import { completenessText, isMissing, mustHaveFor, parseMustHave, type DetailKey, type DetailValues } from "./must-have";

const blank: DetailValues = { supplierName: null, supplierId: null, purchaseCost: null, purchaseCostCertainty: null, purchaseDate: null, purchaseDatePrecision: null, serialNumber: null, warrantyEndsOn: null, warrantyEndsOnPrecision: null, assetTag: null, responsibleDepartmentId: null };
const rule = (id: string, name: string, parentId: string | null, mustHave: DetailKey[] | null = null) => [id, { id, name, parentId, mustHave }] as const;

describe("details an asset must have", () => {
  it("uses the usual ones by kind until someone chooses", () => {
    const cats = new Map([rule("ict", "ICT", null), rule("prn", "Printers", "ict"), rule("chr", "Chairs", null)]);
    expect(mustHaveFor({ categoryDefinitionId: "prn", assetType: "OTHER" }, cats)).toContain("serialNumber");
    expect(mustHaveFor({ categoryDefinitionId: "chr", assetType: "OTHER" }, cats)).toEqual(["supplier", "purchaseCost"]);
    expect(mustHaveFor({ categoryDefinitionId: null, assetType: "LAPTOP" }, cats)).toContain("warranty");
  });
  it("takes the category's own choice, then its parent's", () => {
    const cats = new Map([rule("ict", "ICT", null, ["assetTag"]), rule("prn", "Printers", "ict"), rule("cam", "Cameras", "ict", [])]);
    expect(mustHaveFor({ categoryDefinitionId: "prn", assetType: "PRINTER" }, cats)).toEqual(["assetTag"]);
    expect(mustHaveFor({ categoryDefinitionId: "cam", assetType: "OTHER" }, cats)).toEqual([]);
  });
  it("counts Unknown as an answer", () => {
    expect(isMissing(blank, "purchaseCost")).toBe(true);
    expect(isMissing({ ...blank, purchaseCostCertainty: "UNKNOWN" }, "purchaseCost")).toBe(false);
    expect(isMissing({ ...blank, warrantyEndsOnPrecision: "NOT_APPLICABLE" }, "warranty")).toBe(false);
    expect(isMissing({ ...blank, serialNumber: "  " }, "serialNumber")).toBe(true);
  });
  it("reads only what it knows, and says how complete a report is", () => {
    expect(parseMustHave(["warranty", "colour", "supplier"])).toEqual(["supplier", "warranty"]);
    expect(parseMustHave(null)).toBeNull();
    expect(completenessText({ key: "purchaseCost", needed: 80, recorded: 62 })).toBe("What it cost is recorded for 62 of the 80 assets that need it.");
    expect(completenessText({ key: "warranty", needed: 3, recorded: 3 })).toBe("The warranty is recorded for all 3 assets that need it.");
  });
});
