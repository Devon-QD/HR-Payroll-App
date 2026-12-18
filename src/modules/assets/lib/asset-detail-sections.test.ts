import { describe, expect, it } from "vitest";

import { resolveAssetDetailSection, visibleAssetDetailSection } from "./asset-detail-sections";

describe("asset detail sections", () => {
  it("maps the older section and tab ids onto the six tabs", () => {
    expect(resolveAssetDetailSection("profile")).toBe("overview");
    expect(resolveAssetDetailSection("specs")).toBe("overview");
    expect(resolveAssetDetailSection("resources")).toBe("documents");
    expect(resolveAssetDetailSection("documents")).toBe("documents");
    expect(resolveAssetDetailSection("kit")).toBe("custody");
    expect(resolveAssetDetailSection("lifecycle")).toBe("custody");
    expect(resolveAssetDetailSection("history")).toBe("history");
    expect(resolveAssetDetailSection("finance")).toBe("financials");
    expect(resolveAssetDetailSection("supplies")).toBe("consumables");
  });

  it("keeps the tab ids and falls back to overview", () => {
    for (const id of ["overview", "custody", "consumables", "financials", "verification", "documents", "history"]) {
      expect(resolveAssetDetailSection(id)).toBe(id);
    }
    expect(resolveAssetDetailSection(" Custody ")).toBe("custody");
    expect(resolveAssetDetailSection("nonsense")).toBe("overview");
    expect(resolveAssetDetailSection(null)).toBe("overview");
  });

  it("limits self-service viewers to the overview", () => {
    expect(visibleAssetDetailSection("history", true)).toBe("overview");
    expect(visibleAssetDetailSection("custody", true)).toBe("overview");
    expect(visibleAssetDetailSection("history", false)).toBe("history");
  });
});
