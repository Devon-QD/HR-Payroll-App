/**
 * Classification of records made before the asset platform (slice 1e, design
 * §8 M2/M3 and the M8 wizard). Pure and client-safe.
 *
 * Proposals are worked out from current data each time — nothing is stored
 * or written until an officer confirms — and a confirmation only fills a new
 * field that is still empty. A built-in value someone entered (the asset's
 * category, a location's type) is never changed here.
 */
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { legacyCategoryFor, type CategoryNode } from "@/src/modules/assets/lib/asset-fields";
import type { LocationKind } from "@/src/modules/assets/lib/location-tree";

export type ProposalConfidence = "LIKELY" | "REVIEW";

/** Built-in categories with no single owner: an officer decides (design §8 M2). */
export const REVIEW_CATEGORIES: ReadonlySet<string> = new Set(["OFFICE_EQUIPMENT", "OTHER"]);

function fold(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** "Laptops", "Laptop computers" and "laptop" all match LAPTOP. */
function nameMatchesType(name: string, assetType: string): boolean {
  const type = fold(labelAssetEnum(assetType));
  const words = fold(name).split(" ");
  return words.some((word) => word === type || word === `${type}s` || word === `${type}es`);
}

/**
 * Categories an asset may be given without changing its built-in category:
 * the active definitions that stand for that category, and their sub-categories.
 */
export function compatibleCategories(assetCategory: string, nodes: readonly CategoryNode[]): CategoryNode[] {
  return nodes.filter((node) => node.isActive && legacyCategoryFor(node.id, nodes) === assetCategory);
}

export type CategoryProposal = { categoryId: string; confidence: ProposalConfidence } | null;

/**
 * The configured category to propose: a sub-category named after the asset's
 * type ("Laptops" under Computer equipment) when there is exactly one, else
 * the definition that stands for its built-in category. Office equipment and
 * Other are always for review.
 */
export function proposeCategory(
  asset: { category: string; assetType: string },
  nodes: readonly CategoryNode[],
): CategoryProposal {
  const compatible = compatibleCategories(asset.category, nodes);
  if (compatible.length === 0) return null;
  const confidence: ProposalConfidence = REVIEW_CATEGORIES.has(asset.category) ? "REVIEW" : "LIKELY";
  const byType = compatible.filter((node) => node.legacyCategory === null && nameMatchesType(node.name, asset.assetType));
  if (byType.length === 1) return { categoryId: byType[0].id, confidence };
  const root = compatible.find((node) => node.legacyCategory === asset.category);
  return root ? { categoryId: root.id, confidence } : null;
}

/** May this category be confirmed for this asset here (no built-in change)? */
export function categoryFitsAsset(categoryId: string, assetCategory: string, nodes: readonly CategoryNode[]): boolean {
  const node = nodes.find((n) => n.id === categoryId);
  return Boolean(node?.isActive) && legacyCategoryFor(categoryId, nodes) === assetCategory;
}

/**
 * The responsible department to propose: the current holder's department.
 * Office-assigned and pool assets have no proposal (an officer decides).
 */
export function proposeDepartment(holder: { departmentId: string | null } | null): string | null {
  return holder?.departmentId ?? null;
}

/** Location kind from the free-text type entered before the location tree. */
export function proposeLocationKind(locationType: string | null): LocationKind | null {
  switch (fold(locationType ?? "")) {
    case "site":
    case "campus":
      return "SITE";
    case "building":
      return "BUILDING";
    case "floor":
    case "level":
      return "FLOOR";
    case "room":
    case "office":
    case "suite":
    case "meeting room":
    case "conference room":
      return "ROOM";
    case "store":
    case "storage":
    case "store room":
    case "storeroom":
    case "warehouse":
      return "STORAGE";
    case "wing":
    case "zone":
      return "ZONE";
    default:
      // "Remote", "Home", blanks: not a physical place to classify by rule.
      return null;
  }
}

export type ProposalGroup<T> = { key: string; items: T[] };

/** Group items by proposal so an officer can confirm a whole group at once. */
export function groupByProposal<T>(items: readonly T[], keyOf: (item: T) => string | null): ProposalGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item) ?? "";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  // Items with a proposal first, the ones needing a decision last.
  return [...groups]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : 0))
    .map(([key, list]) => ({ key, items: list }));
}
