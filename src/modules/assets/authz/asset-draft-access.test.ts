import { describe, expect, it } from "vitest";

import { buildAssetAccess } from "@/src/modules/assets/authz/asset-access";
import { canApproveAssetDraft, canSubmitAssetDraft, canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { type AssetGrant, type AssetGroupIndex, noGroupWhere } from "@/src/modules/assets/authz/asset-scope";
import { REGISTER_LEVEL_ACTIONS } from "@/src/modules/assets/lib/asset-registers";

const nodes = [
  { id: "laptops", parentId: null, name: "Laptops", sortOrder: 1, managementGroupId: "ict", legacyCategory: "COMPUTER_EQUIPMENT" },
  { id: "chairs", parentId: null, name: "Chairs", sortOrder: 2, managementGroupId: "furniture", legacyCategory: "FURNITURE" },
  { id: "loose", parentId: null, name: "Loose", sortOrder: 3, managementGroupId: null, legacyCategory: "OTHER" },
] as unknown as Parameters<typeof canSubmitAssetDraft>[2];

const index: AssetGroupIndex = {
  definitionGroups: new Map<string, string | null>([["laptops", "ict"], ["chairs", "furniture"], ["loose", null]]),
  legacyCategoryGroups: new Map<string, string | null>([["COMPUTER_EQUIPMENT", "ict"]]),
  departmentParents: new Map(),
} as unknown as AssetGroupIndex;

function access(permissions: string[], level: "VIEW" | "MANAGE" | null) {
  const grants: AssetGrant[] = level
    ? [{ id: "g", source: "department", actions: [...REGISTER_LEVEL_ACTIONS[level]], organisationWide: false, categoryCodes: [], locationIds: [], managementGroupIds: ["furniture"], departmentIds: [] }]
    : [];
  const capabilities = {
    userId: "me",
    permissions,
    roleCodes: [],
    can: (code: string) => permissions.includes(code),
    canAny: (...codes: string[]) => codes.some((code) => permissions.includes(code)),
  };
  return buildAssetAccess({ capabilities, organizationId: "org", grants, groups: index } as unknown as Parameters<typeof buildAssetAccess>[0]);
}

const chair = { categoryDefinitionId: "chairs", category: "FURNITURE" };
const laptop = { categoryDefinitionId: "laptops", category: "COMPUTER_EQUIPMENT" };

describe("adding assets to a register", () => {
  it("someone who manages Furniture enters and approves furniture only", () => {
    const manager = access([], "MANAGE");
    expect(canSubmitAssetDrafts(manager)).toBe(true);
    expect(entersAnyAsset(manager)).toBe(false);
    expect(canSubmitAssetDraft(manager, chair, nodes)).toBe(true);
    expect(canApproveAssetDraft(manager, chair, nodes)).toBe(true);
    expect(canSubmitAssetDraft(manager, laptop, nodes)).toBe(false);
    expect(canApproveAssetDraft(manager, laptop, nodes)).toBe(false);
    expect(canApproveAssetDraft(manager, { categoryDefinitionId: "loose" }, nodes)).toBe(false);
  });

  it("goes by the category itself, not by what the form says the built-in one is", () => {
    expect(canSubmitAssetDraft(access([], "MANAGE"), { categoryDefinitionId: "laptops", category: "FURNITURE" }, nodes)).toBe(false);
  });

  it("several at once stays with the assets team", () => {
    expect(canSubmitAssetDraft(access([], "MANAGE"), { ...chair, bulkReceive: "1" }, nodes)).toBe(false);
    expect(canApproveAssetDraft(access([], "MANAGE"), { ...chair, bulkReceive: "1" }, nodes)).toBe(false);
  });

  it("View only adds nothing", () => {
    expect(canSubmitAssetDrafts(access([], "VIEW"))).toBe(false);
    expect(canSubmitAssetDraft(access([], "VIEW"), chair, nodes)).toBe(false);
  });

  it("an intake clerk enters anything and approves nothing", () => {
    const clerk = access(["assets.intake.submit"], null);
    expect(canSubmitAssetDraft(clerk, laptop, nodes)).toBe(true);
    expect(canApproveAssetDraft(clerk, laptop, nodes)).toBe(false);
  });

  it("offers only categories of the person's registers", () => {
    const manager = access([], "MANAGE");
    expect(manager.canInCategory("register", { category: "FURNITURE", categoryDefinitionId: "chairs" })).toBe(true);
    expect(manager.canInCategory("register", { category: "COMPUTER_EQUIPMENT", categoryDefinitionId: "laptops" })).toBe(false);
    expect(manager.canInCategory("register", { category: "OTHER", categoryDefinitionId: "loose" })).toBe(false);
  });
});

it("assets in no register: an ungrouped category, or none and an ungrouped built-in one", () => {
  expect(noGroupWhere(index)).toEqual({
    OR: [
      { AND: [{ categoryDefinitionId: { not: null } }, { categoryDefinitionId: { notIn: ["laptops", "chairs"] } }] },
      { categoryDefinitionId: null, category: { notIn: ["COMPUTER_EQUIPMENT"] } },
    ],
  });
});
