import { describe, expect, it } from "vitest";

import type { CategoryNode } from "@/src/modules/assets/lib/asset-fields";
import { followingCategories, moveSummary, registerCategories, topKinds } from "@/src/modules/assets/lib/move-register";

const node = (id: string, parentId: string | null, managementGroupId: string | null, more: Partial<CategoryNode> = {}): CategoryNode => ({
  id, code: id.toUpperCase(), name: id, parentId, managementGroupId, legacyCategory: null, isActive: true, sortOrder: 0, ...more,
});
const nodes = [
  node("office", null, null),
  node("printers", "office", null),
  node("labels", "printers", null),
  node("copiers", "office", "furniture"),
  node("laptops", null, "ict"),
  node("old", null, "ict", { isActive: false }),
];

describe("moving to another register", () => {
  it("takes the kinds under it, but not one with a register of its own", () => {
    expect(followingCategories("printers", nodes)).toEqual(["printers", "labels"]);
    expect(followingCategories("office", nodes)).toEqual(["office", "printers", "labels"]);
  });

  it("does not set a register twice when one picked kind already follows another", () => {
    expect(topKinds(["labels", "printers", "printers", "laptops"], nodes)).toEqual(["printers", "laptops"]);
    expect(topKinds(["office", "copiers"], nodes)).toEqual(["office", "copiers"]);
  });

  it("offers only active kinds already in the register, with their parents", () => {
    expect(registerCategories("ict", nodes)).toEqual([{ id: "laptops", label: "laptops" }]);
    expect(registerCategories("furniture", nodes)).toEqual([{ id: "copiers", label: "office › copiers" }]);
  });

  it("says what will change", () => {
    const kinds = [{ id: "printers", name: "Printers", assetCount: 1, also: ["Label printers"] }];
    expect(moveSummary({ scope: "kind", registerName: "ICT", count: 1, kinds })).toContain("Everything in Printers moves to ICT: 1 asset now, and any added later. That includes Label printers.");
    expect(moveSummary({ scope: "only", registerName: "ICT", count: 1, kinds })).toContain("This asset moves to ICT.");
    expect(moveSummary({ scope: "only", registerName: "ICT", count: 3, kinds: null })).toContain("These 3 assets move to ICT.");
  });
});
