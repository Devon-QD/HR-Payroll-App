import { describe, expect, it } from "vitest";

import { resolveAssetDetailSection } from "./asset-detail-sections";

describe("asset detail sections", () => {
  it("maps legacy tab ids onto the three sections", () => {
    expect(resolveAssetDetailSection("overview")).toBe("profile");
    expect(resolveAssetDetailSection("specs")).toBe("profile");
    expect(resolveAssetDetailSection("documents")).toBe("resources");
    expect(resolveAssetDetailSection("kit")).toBe("resources");
    expect(resolveAssetDetailSection("history")).toBe("lifecycle");
    expect(resolveAssetDetailSection("custody")).toBe("lifecycle");
  });

  it("keeps canonical section ids and falls back to profile", () => {
    expect(resolveAssetDetailSection("profile")).toBe("profile");
    expect(resolveAssetDetailSection("resources")).toBe("resources");
    expect(resolveAssetDetailSection("lifecycle")).toBe("lifecycle");
    expect(resolveAssetDetailSection(" Tab ")).toBe("profile");
    expect(resolveAssetDetailSection(null)).toBe("profile");
    expect(resolveAssetDetailSection("finance")).toBe("profile");
  });
});
