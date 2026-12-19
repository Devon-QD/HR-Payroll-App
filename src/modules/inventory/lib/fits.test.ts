import { describe, expect, it } from "vitest";

import { distinctModels, modelLabel, normalizeModel, ruleFitsAsset } from "@/src/modules/inventory/lib/fits";

const printer = { id: "a1", manufacturer: "HP", modelName: "Color LaserJet Pro 4301fdw" };

describe("ruleFitsAsset", () => {
  it("matches one named asset only", () => {
    expect(ruleFitsAsset({ assetId: "a1", manufacturer: null, modelName: null }, printer)).toBe(true);
    expect(ruleFitsAsset({ assetId: "a2", manufacturer: null, modelName: null }, printer)).toBe(false);
  });

  it("matches every asset of a model, ignoring case and punctuation", () => {
    expect(ruleFitsAsset({ assetId: null, manufacturer: "hp", modelName: "color laserjet-pro 4301FDW" }, printer)).toBe(true);
    expect(ruleFitsAsset({ assetId: null, manufacturer: null, modelName: "Color LaserJet Pro 4301fdw" }, printer)).toBe(true);
  });

  it("refuses a different model or maker", () => {
    expect(ruleFitsAsset({ assetId: null, manufacturer: "HP", modelName: "LaserJet Pro 4001" }, printer)).toBe(false);
    expect(ruleFitsAsset({ assetId: null, manufacturer: "Canon", modelName: "Color LaserJet Pro 4301fdw" }, printer)).toBe(false);
  });

  it("never matches an empty model rule or an asset without a model", () => {
    expect(ruleFitsAsset({ assetId: null, manufacturer: "HP", modelName: "  " }, printer)).toBe(false);
    expect(ruleFitsAsset({ assetId: null, manufacturer: null, modelName: "X1" }, { id: "b", manufacturer: null, modelName: null })).toBe(false);
  });
});

describe("helpers", () => {
  it("normalizes model text", () => {
    expect(normalizeModel("  LaserJet  Pro/4301 ")).toBe("laserjet pro 4301");
    expect(normalizeModel(null)).toBe("");
  });

  it("labels and groups models", () => {
    expect(modelLabel("HP", "4301")).toBe("HP 4301");
    expect(modelLabel(null, "4301")).toBe("4301");
    expect(
      distinctModels([
        { manufacturer: "HP", modelName: "4301" },
        { manufacturer: "hp", modelName: "4301 " },
        { manufacturer: "Canon", modelName: "C3226" },
        { manufacturer: "Dell", modelName: null },
      ]),
    ).toEqual([
      { manufacturer: "Canon", modelName: "C3226", count: 1 },
      { manufacturer: "HP", modelName: "4301", count: 2 },
    ]);
  });
});
