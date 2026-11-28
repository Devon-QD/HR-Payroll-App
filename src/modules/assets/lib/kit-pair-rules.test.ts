import { describe, expect, it } from "vitest";

import { validateKitPair, validateKitUnpair } from "./kit-pair-rules";

describe("validateKitPair", () => {
  const parent = { id: "p1", parentAssetId: null };

  it("allows pairing an unpaired accessory under a free parent", () => {
    expect(
      validateKitPair(parent, {
        id: "c1",
        parentAssetId: null,
        childCount: 0,
      }),
    ).toBeNull();
  });

  it("refuses pairing an asset with itself", () => {
    expect(
      validateKitPair(parent, {
        id: "p1",
        parentAssetId: null,
        childCount: 0,
      }),
    ).toMatch(/itself/);
  });

  it("refuses when the parent is already a child", () => {
    expect(
      validateKitPair(
        { id: "p1", parentAssetId: "grand" },
        { id: "c1", parentAssetId: null, childCount: 0 },
      ),
    ).toMatch(/parent is already paired/);
  });

  it("refuses when the child is already paired", () => {
    expect(
      validateKitPair(parent, {
        id: "c1",
        parentAssetId: "other",
        childCount: 0,
      }),
    ).toMatch(/already paired/);
  });

  it("refuses promoting a parent-of-children into a child (one-level kits)", () => {
    expect(
      validateKitPair(parent, {
        id: "c1",
        parentAssetId: null,
        childCount: 2,
      }),
    ).toMatch(/paired children/);
  });
});

describe("validateKitUnpair", () => {
  it("allows unpair when the asset has a parent", () => {
    expect(validateKitUnpair({ parentAssetId: "p1" })).toBeNull();
  });

  it("refuses unpair when the asset is not paired", () => {
    expect(validateKitUnpair({ parentAssetId: null })).toMatch(/not paired/);
  });
});
