import { describe, expect, it } from "vitest";

import {
  assetLookupCode,
  buildAssetLookupPath,
  buildAssetLookupUrl,
  normalizeAssetLookupQuery,
} from "./asset-lookup";

describe("asset-lookup", () => {
  it("prefers asset tag over asset number for the opaque code", () => {
    expect(
      assetLookupCode({ assetNumber: "AST-0001", assetTag: "TAG-9" }),
    ).toBe("TAG-9");
    expect(
      assetLookupCode({ assetNumber: "AST-0001", assetTag: "  " }),
    ).toBe("AST-0001");
  });

  it("builds an opaque lookup path without HR/finance fields", () => {
    const path = buildAssetLookupPath("TAG-9");
    expect(path).toBe("/assets/by-tag?q=TAG-9");
    expect(path).not.toMatch(/employee|cost|salary|pay/i);
  });

  it("builds absolute lookup URLs when origin is known", () => {
    expect(buildAssetLookupUrl("AST-1", "https://app.example")).toBe(
      "https://app.example/assets/by-tag?q=AST-1",
    );
    expect(buildAssetLookupUrl("AST-1", null)).toBe("/assets/by-tag?q=AST-1");
  });

  it("normalizes lookup query input", () => {
    expect(normalizeAssetLookupQuery("  AST-1  ")).toBe("AST-1");
    expect(normalizeAssetLookupQuery(undefined)).toBe("");
  });
});
