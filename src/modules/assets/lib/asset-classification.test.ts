import { describe, expect, it } from "vitest";

import {
  categoryFitsAsset,
  compatibleCategories,
  groupByProposal,
  proposeCategory,
  proposeDepartment,
  proposeLocationKind,
} from "@/src/modules/assets/lib/asset-classification";
import type { CategoryNode } from "@/src/modules/assets/lib/asset-fields";

const cat = (
  id: string,
  name: string,
  parentId: string | null,
  legacyCategory: string | null,
  extra: Partial<CategoryNode> = {},
): CategoryNode => ({
  id,
  code: id.toUpperCase(),
  name,
  parentId,
  managementGroupId: null,
  legacyCategory,
  isActive: true,
  sortOrder: 0,
  ...extra,
});

// Computer equipment › Laptops / Desktops; Furniture; Office equipment; Other; a retired child.
const nodes: CategoryNode[] = [
  cat("comp", "Computer equipment", null, "COMPUTER_EQUIPMENT", { managementGroupId: "ict" }),
  cat("laptops", "Laptops", "comp", null),
  cat("desktops", "Desktop computers", "comp", null),
  cat("furn", "Furniture", null, "FURNITURE"),
  cat("office", "Office equipment", null, "OFFICE_EQUIPMENT"),
  cat("other", "Other", null, "OTHER"),
  cat("old-tablets", "Tablets", "comp", null, { isActive: false }),
];

describe("category proposals", () => {
  it("a sub-category named after the asset type wins; otherwise the built-in's own", () => {
    expect(proposeCategory({ category: "COMPUTER_EQUIPMENT", assetType: "LAPTOP" }, nodes)).toEqual({
      categoryId: "laptops",
      confidence: "LIKELY",
    });
    expect(proposeCategory({ category: "COMPUTER_EQUIPMENT", assetType: "DESKTOP" }, nodes)?.categoryId).toBe(
      "desktops",
    );
    expect(proposeCategory({ category: "COMPUTER_EQUIPMENT", assetType: "PRINTER" }, nodes)?.categoryId).toBe("comp");
    // A retired sub-category is never proposed.
    expect(proposeCategory({ category: "COMPUTER_EQUIPMENT", assetType: "TABLET" }, nodes)?.categoryId).toBe("comp");
  });

  it("office equipment and other are for review", () => {
    expect(proposeCategory({ category: "OFFICE_EQUIPMENT", assetType: "PRINTER" }, nodes)).toEqual({
      categoryId: "office",
      confidence: "REVIEW",
    });
    expect(proposeCategory({ category: "OTHER", assetType: "OTHER" }, nodes)?.confidence).toBe("REVIEW");
  });

  it("no proposal before categories are set up", () => {
    expect(proposeCategory({ category: "FURNITURE", assetType: "OTHER" }, [])).toBeNull();
  });

  it("only categories that keep the built-in category may be confirmed", () => {
    expect(compatibleCategories("COMPUTER_EQUIPMENT", nodes).map((n) => n.id).sort()).toEqual([
      "comp",
      "desktops",
      "laptops",
    ]);
    expect(categoryFitsAsset("laptops", "COMPUTER_EQUIPMENT", nodes)).toBe(true);
    // Furniture for a laptop would change what was entered: refused here.
    expect(categoryFitsAsset("furn", "COMPUTER_EQUIPMENT", nodes)).toBe(false);
    expect(categoryFitsAsset("old-tablets", "COMPUTER_EQUIPMENT", nodes)).toBe(false);
    expect(categoryFitsAsset("gone", "COMPUTER_EQUIPMENT", nodes)).toBe(false);
  });
});

describe("department and location proposals", () => {
  it("department comes from the holder", () => {
    expect(proposeDepartment({ departmentId: "fin" })).toBe("fin");
    expect(proposeDepartment({ departmentId: null })).toBeNull();
    expect(proposeDepartment(null)).toBeNull();
  });

  it("location type from what was entered before the tree", () => {
    expect(proposeLocationKind("ROOM")).toBe("ROOM");
    expect(proposeLocationKind("Office")).toBe("ROOM");
    expect(proposeLocationKind("BUILDING")).toBe("BUILDING");
    expect(proposeLocationKind("Store room")).toBe("STORAGE");
    expect(proposeLocationKind("REMOTE")).toBeNull();
    expect(proposeLocationKind(null)).toBeNull();
  });

  it("groups put items needing a decision last", () => {
    const groups = groupByProposal(["a", "b", "c", "d"], (x) => (x === "b" ? null : x === "d" ? "a" : x));
    expect(groups.map((g) => [g.key, g.items])).toEqual([
      ["a", ["a", "d"]],
      ["c", ["c"]],
      ["", ["b"]],
    ]);
  });
});
