import { describe, expect, it } from "vitest";

import { ASSET_DETAIL_SECTIONS, assetDetailPlace, resolveAssetDetailTarget } from "./asset-detail-sections";

const place = (value: string | null, isSelfService = false) => assetDetailPlace(resolveAssetDetailTarget(value), isSelfService);

describe("asset detail sections", () => {
  it("keeps every tab id and falls back to overview", () => {
    for (const id of ASSET_DETAIL_SECTIONS) expect(place(id)).toEqual({ section: id, fold: null });
    for (const id of ["nonsense", "", null]) expect(place(id)).toEqual({ section: "overview", fold: null });
  });

  it("lands older tab names on the part they meant, opened", () => {
    for (const id of ["custody", " Custody ", "lifecycle"]) expect(place(id)).toEqual({ section: "history", fold: "custody" });
    expect(place("verification")).toEqual({ section: "history", fold: "verification" });
    expect(place("kit")).toEqual({ section: "overview", fold: "kit" });
    expect(place("specs")).toEqual({ section: "overview", fold: null });
    expect(place("resources").section).toBe("documents");
    expect(place("finance").section).toBe("financials");
  });

  it("limits self-service viewers to the overview", () => {
    for (const id of ["history", "custody", "verification", "financials", "documents"]) {
      expect(place(id, true)).toEqual({ section: "overview", fold: null });
    }
  });
});
