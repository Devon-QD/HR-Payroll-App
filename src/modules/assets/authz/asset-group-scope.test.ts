/**
 * Management groups as a scope dimension (slice 1b). An asset's group comes
 * from its configured category, or — before it has one — from the category
 * that stands for its built-in category.
 */
import { describe, expect, it } from "vitest";

import type { Prisma } from "@/generated/prisma/client";
import { buildAssetAccess } from "@/src/modules/assets/authz/asset-access";
import {
  validateAssetGrantInput,
  type AssetGrantInput,
  type GrantValidationContext,
} from "@/src/modules/assets/authz/asset-grant-input";
import {
  assetScopeWhere,
  canActOnAsset,
  canMoveAsset,
  compileAssetScope,
  effectiveGroupId,
  grantIsWithin,
  type AssetGrant,
  type AssetGroupIndex,
  type AssetScopeFacts,
} from "@/src/modules/assets/authz/asset-scope";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

const ICT = "grp-ict";
const FURN = "grp-furniture";
const FACILITIES = "grp-facilities";
const GM_OFFICE = "loc-gm";

// Configured categories: Laptops (ICT), Desks (Furniture), Air conditioning
// (Facilities), Office equipment (no group yet). The legacy categories
// COMPUTER_EQUIPMENT and FURNITURE are stood for by ICT / Furniture ones.
const index: AssetGroupIndex = {
  definitionGroups: new Map<string, string | null>([
    ["cat-laptops", ICT],
    ["cat-computer", ICT],
    ["cat-desks", FURN],
    ["cat-furniture", FURN],
    ["cat-ac", FACILITIES],
    ["cat-office", null],
  ]),
  legacyCategoryGroups: new Map<string, string | null>([
    ["COMPUTER_EQUIPMENT", ICT],
    ["FURNITURE", FURN],
    ["OFFICE_EQUIPMENT", null],
  ]),
};

type TestAsset = AssetScopeFacts & { id: string };
const assets: TestAsset[] = [
  { id: "laptop", category: "COMPUTER_EQUIPMENT", categoryDefinitionId: "cat-laptops", locationId: null, responsibleDepartmentId: null },
  { id: "old-desktop", category: "COMPUTER_EQUIPMENT", categoryDefinitionId: null, locationId: GM_OFFICE, responsibleDepartmentId: null },
  { id: "desk", category: "FURNITURE", categoryDefinitionId: "cat-desks", locationId: GM_OFFICE, responsibleDepartmentId: null },
  { id: "old-chair", category: "FURNITURE", categoryDefinitionId: null, locationId: GM_OFFICE, responsibleDepartmentId: null },
  // Stored as OTHER, but its configured category puts it with Facilities.
  { id: "wall-ac", category: "OTHER", categoryDefinitionId: "cat-ac", locationId: GM_OFFICE, responsibleDepartmentId: null },
  { id: "phone", category: "OFFICE_EQUIPMENT", categoryDefinitionId: null, locationId: GM_OFFICE, responsibleDepartmentId: null },
  { id: "printer", category: "OFFICE_EQUIPMENT", categoryDefinitionId: "cat-office", locationId: null, responsibleDepartmentId: null },
  // Legacy category says ICT, configured category says Furniture: the
  // configured one wins.
  { id: "monitor-arm", category: "COMPUTER_EQUIPMENT", categoryDefinitionId: "cat-desks", locationId: null, responsibleDepartmentId: null },
];

function grant(partial: Partial<AssetGrant> & Pick<AssetGrant, "actions">): AssetGrant {
  return {
    id: partial.id ?? "g",
    source: partial.source ?? "group",
    organisationWide: false,
    categoryCodes: [],
    locationIds: [],
    managementGroupIds: [],
    departmentIds: [],
    ...partial,
  };
}

function matches(where: Prisma.AssetWhereInput, asset: TestAsset): boolean {
  for (const [key, value] of Object.entries(where)) {
    if (key === "AND") {
      if (!(value as Prisma.AssetWhereInput[]).every((w) => matches(w, asset))) return false;
    } else if (key === "OR") {
      if (!(value as Prisma.AssetWhereInput[]).some((w) => matches(w, asset))) return false;
    } else if (key === "id") {
      if (!(value as { in: string[] }).in.includes(asset.id)) return false;
    } else if (key === "category") {
      if (!(value as { in: string[] }).in.includes(asset.category)) return false;
    } else if (key === "categoryDefinitionId") {
      if (value === null) {
        if (asset.categoryDefinitionId !== null) return false;
      } else if (
        !asset.categoryDefinitionId ||
        !(value as { in: string[] }).in.includes(asset.categoryDefinitionId)
      ) {
        return false;
      }
    } else if (key === "locationId") {
      if (!asset.locationId || !(value as { in: string[] }).in.includes(asset.locationId)) return false;
    } else {
      throw new Error(`Unexpected filter key ${key}`);
    }
  }
  return true;
}

const visible = (grants: AssetGrant[], action: "view" | "edit" = "view") => {
  const where = assetScopeWhere(compileAssetScope(grants, action, index));
  return assets.filter((asset) => matches(where, asset)).map((asset) => asset.id);
};

describe("effective group", () => {
  it("comes from the configured category, else the built-in one, else none", () => {
    const group = (id: string) => effectiveGroupId(assets.find((a) => a.id === id)!, index);
    expect(group("laptop")).toBe(ICT);
    expect(group("old-desktop")).toBe(ICT);
    expect(group("wall-ac")).toBe(FACILITIES);
    expect(group("phone")).toBeNull();
    expect(group("printer")).toBeNull();
    expect(group("monitor-arm")).toBe(FURN);
  });
});

describe("group-scoped grants", () => {
  const ictMembers = [grant({ actions: ["view", "edit"], managementGroupIds: [ICT] })];
  const furnitureMembers = [grant({ actions: ["view", "edit"], managementGroupIds: [FURN] })];

  it("ICT sees configured and not-yet-configured ICT assets, nothing else", () => {
    expect(visible(ictMembers)).toEqual(["laptop", "old-desktop"]);
  });

  it("Furniture sees furniture, including an item stored under a computer built-in category", () => {
    expect(visible(furnitureMembers)).toEqual(["desk", "old-chair", "monitor-arm"]);
  });

  it("assets in no group are reached only by organisation-wide or category grants", () => {
    const everyGroup = [grant({ actions: ["view"], managementGroupIds: [ICT, FURN, FACILITIES] })];
    expect(visible(everyGroup)).not.toContain("phone");
    expect(visible(everyGroup)).not.toContain("printer");
    expect(visible([grant({ actions: ["view"], categoryCodes: ["OFFICE_EQUIPMENT"] })])).toEqual([
      "phone",
      "printer",
    ]);
  });

  it("a group with no categories yet holds nothing", () => {
    expect(compileAssetScope([grant({ actions: ["view"], managementGroupIds: ["grp-fleet"] })], "view", index)).toEqual({
      kind: "none",
    });
  });

  it("group AND location within one grant", () => {
    const ictInGm = [grant({ actions: ["view"], managementGroupIds: [ICT], locationIds: [GM_OFFICE] })];
    expect(visible(ictInGm)).toEqual(["old-desktop"]);
  });

  it("the compiled filter and the per-asset check always agree", () => {
    const sets: AssetGrant[][] = [
      ictMembers,
      furnitureMembers,
      [grant({ actions: ["view"], managementGroupIds: [FACILITIES], locationIds: [GM_OFFICE] })],
      [...ictMembers, grant({ id: "b", actions: ["view"], categoryCodes: ["OFFICE_EQUIPMENT"] })],
    ];
    for (const grants of sets) {
      const where = assetScopeWhere(compileAssetScope(grants, "view", index));
      for (const asset of assets) {
        expect(matches(where, asset)).toBe(canActOnAsset(grants, "view", asset, index));
      }
    }
  });

  it("moving an asset into another group's category needs edit on both sides", () => {
    const laptop = assets[0];
    const asDesk = { ...laptop, categoryDefinitionId: "cat-desks", category: "FURNITURE" };
    expect(canMoveAsset(ictMembers, "edit", laptop, asDesk, index)).toBe(false);
    expect(canMoveAsset(furnitureMembers, "edit", laptop, asDesk, index)).toBe(false);
    expect(canMoveAsset([...ictMembers, ...furnitureMembers], "edit", laptop, asDesk, index)).toBe(true);
  });

  it("access built with the index uses it for lists and single assets", () => {
    const access = buildAssetAccess({
      capabilities: { can: () => false } as unknown as UserCapabilities,
      organizationId: "org",
      grants: ictMembers,
      groups: index,
    });
    expect(access.canOn("view", assets[0])).toBe(true);
    expect(access.canOn("view", assets[2])).toBe(false);
    expect(access.canEverywhere("view")).toBe(false);
  });
});

describe("delegation and validation with groups", () => {
  it("a delegation cannot drop or widen the parent's group limit", () => {
    const parent = grant({ actions: ["view", "edit"], managementGroupIds: [ICT] });
    expect(grantIsWithin(grant({ actions: ["view"], managementGroupIds: [ICT], locationIds: [GM_OFFICE] }), parent)).toBe(true);
    expect(grantIsWithin(grant({ actions: ["view"], managementGroupIds: [ICT, FURN] }), parent)).toBe(false);
    expect(grantIsWithin(grant({ actions: ["view"], locationIds: [GM_OFFICE] }), parent)).toBe(false);
  });

  const base: AssetGrantInput = {
    subjectKind: "group",
    subjectId: ICT,
    actions: ["view", "edit"],
    organisationWide: false,
    categoryCodes: [],
    locationIds: [],
    managementGroupIds: [ICT],
    departmentIds: [],
    effectiveFrom: new Date("2027-01-01T00:00:00Z"),
    effectiveUntil: null,
    reason: null,
    delegatedFromGrantId: null,
  };
  const context: GrantValidationContext = {
    knownLocationIds: new Set(),
    knownGroupIds: new Set([ICT]),
    knownDepartmentIds: new Set(),
    subjectExists: true,
    actorIsAdministrator: true,
    parent: null,
    actorUserId: "admin",
  };

  it("a group-limited grant to a group's members is valid", () => {
    expect(validateAssetGrantInput(base, context).ok).toBe(true);
  });

  it("an unknown or retired group is refused", () => {
    const result = validateAssetGrantInput({ ...base, managementGroupIds: ["grp-gone"] }, context);
    expect(!result.ok && result.message).toContain("no longer exists");
  });

  it("organisation-wide and a group limit cannot be combined", () => {
    const result = validateAssetGrantInput({ ...base, organisationWide: true }, context);
    expect(!result.ok && result.message).toContain("cannot also be limited");
  });
});
