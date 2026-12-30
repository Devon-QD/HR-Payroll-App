import { describe, expect, it } from "vitest";

import { resourceSetup } from "./setup-links";
import type { AssetNavAccess } from "./asset-sections";

const access = (everywhere: boolean, edit: boolean) => ({ can: () => edit, canEverywhere: () => everywhere }) as unknown as AssetNavAccess;

describe("Resources setup", () => {
  it("lists every setup page once, registers first", () => {
    const groups = resourceSetup(access(true, true), () => true);
    expect(groups.map((group) => group.title)).toEqual(["Registers", "Equipment", "Supplies", "Records to complete"]);
    const hrefs = groups.flatMap((group) => group.links.map((link) => link.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs).toHaveLength(13);
  });
  it("shows only what the person may set up", () => {
    expect(resourceSetup(null, () => false)).toEqual([]);
    expect(resourceSetup(null, (permission) => permission === "inventory.thresholds.manage").flatMap((group) => group.links.map((link) => link.id))).toEqual(["stock-levels"]);
    expect(resourceSetup(access(false, true), () => false).map((group) => group.title)).toEqual(["Records to complete"]);
  });
});
