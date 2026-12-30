import { describe, expect, it } from "vitest";

import {
  assetSections,
  assetSetupLinks,
  warrantyShortLabel,
  type AssetNavAccess,
} from "@/src/modules/assets/lib/asset-sections";

const access = (allowed: string[]): AssetNavAccess => ({
  can: (action) => allowed.includes(action),
  canEverywhere: (action) => allowed.includes(action),
});

describe("asset sections", () => {
  it("everyone with asset access sees the register, locations and departments", () => {
    expect(assetSections(access([])).map((s) => s.key)).toEqual(["overview", "register", "locations", "people", "activity"]);
  });

  it("counts and setup follow what the person may do", () => {
    const keys = assetSections(access(["verify", "configure_categories"])).map((s) => s.key);
    expect(keys).toEqual(["overview", "register", "locations", "people", "activity", "counts", "setup"]);
    // Whoever sees the whole register may look at the checks; whoever edits some of it checks that part.
    for (const right of ["view", "edit"]) expect(assetSections(access([right])).map((s) => s.key)).toContain("counts");
  });

  it("setup is one page, listing what the viewer may set up", () => {
    expect(assetSections(access(["manage_permissions"])).at(-1)).toMatchObject({ key: "setup", href: "/assets/settings" });
    expect(assetSections(access(["edit"])).at(-1)).toMatchObject({ key: "setup", href: "/assets/settings" });
    expect(assetSetupLinks(access(["configure_categories", "manage_permissions", "edit"])).map((l) => l.key)).toEqual([
      "groups",
      "lists",
      "access",
      "classify",
      "missing",
      "names",
    ]);
  });
});

describe("warranty short label", () => {
  const today = "2026-12-06";
  it("reads in plain words", () => {
    expect(warrantyShortLabel(null, today)).toEqual({ label: "Not recorded", tone: "muted" });
    expect(warrantyShortLabel("2028-08-28", today)).toEqual({ label: "Until Aug 2028", tone: "ok" });
    expect(warrantyShortLabel("2026-12-18", today)).toEqual({ label: "Ends in 12 days", tone: "soon" });
    expect(warrantyShortLabel("2026-12-06", today)).toEqual({ label: "Ends today", tone: "soon" });
    expect(warrantyShortLabel("2026-12-05", today)).toEqual({ label: "Expired 1 day ago", tone: "expired" });
    expect(warrantyShortLabel("2026-11-17", today).label).toBe("Expired 3 wk ago");
    expect(warrantyShortLabel("2026-06-05", today).label).toBe("Expired 6 mo ago");
    expect(warrantyShortLabel("2025-05-27", today).label).toBe("Expired 1 yr ago");
  });
});
