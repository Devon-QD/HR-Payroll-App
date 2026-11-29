import { describe, expect, it } from "vitest";

import { parseAssetWorkspaceMode } from "./asset-workspace-mode";

describe("asset workspace mode", () => {
  it("defaults to standard when nothing is stored", () => {
    expect(parseAssetWorkspaceMode(null)).toBe("standard");
    expect(parseAssetWorkspaceMode(undefined)).toBe("standard");
    expect(parseAssetWorkspaceMode("")).toBe("standard");
  });

  it("accepts only the advanced token", () => {
    expect(parseAssetWorkspaceMode("advanced")).toBe("advanced");
    expect(parseAssetWorkspaceMode("standard")).toBe("standard");
    expect(parseAssetWorkspaceMode("basic")).toBe("standard");
    expect(parseAssetWorkspaceMode("ADVANCED")).toBe("standard");
  });
});
