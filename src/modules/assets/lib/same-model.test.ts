import { describe, expect, it } from "vitest";

import { sameModel } from "@/src/modules/assets/lib/same-model";

describe("sameModel", () => {
  it("matches model names regardless of case, spacing and punctuation", () => {
    expect(sameModel({ manufacturer: "HP", modelName: "LaserJet Pro 4301" }, { manufacturer: "hp", modelName: "laserjet-pro  4301" })).toBe(true);
  });
  it("lets a blank maker match, but not a different one", () => {
    expect(sameModel({ manufacturer: null, modelName: "4301" }, { manufacturer: "HP", modelName: "4301" })).toBe(true);
    expect(sameModel({ manufacturer: "Canon", modelName: "4301" }, { manufacturer: "HP", modelName: "4301" })).toBe(false);
  });
  it("never matches without a model name", () => {
    expect(sameModel({ manufacturer: "HP", modelName: null }, { manufacturer: "HP", modelName: null })).toBe(false);
    expect(sameModel({ manufacturer: "HP", modelName: " " }, { manufacturer: "HP", modelName: "-" })).toBe(false);
  });
});
