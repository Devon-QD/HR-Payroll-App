import { describe, expect, it } from "vitest";

import type { Prisma } from "@/generated/prisma/client";
import { buildAssetAccess, permissionGrants } from "@/src/modules/assets/authz/asset-access";
import { ASSET_ACTIONS, type AssetAction } from "@/src/modules/assets/authz/asset-actions";
import {
  assetScopeWhere,
  canActOnAsset,
  canMoveAsset,
  compileAssetScope,
  grantIsWithin,
  type AssetGrant,
  type AssetScopeFacts,
} from "@/src/modules/assets/authz/asset-scope";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

// ---------------------------------------------------------------------------
// Fixtures: one shared General Manager's Office (brief scenario A) and a store.
// ---------------------------------------------------------------------------
const GM_OFFICE = "loc-gm-office";
const STORE = "loc-central-store";
const FINANCE = "loc-finance";

type TestAsset = AssetScopeFacts & { id: string };

const furniture: TestAsset[] = [
  { id: "desk", category: "FURNITURE", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "chair", category: "FURNITURE", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "visitor-1", category: "FURNITURE", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "visitor-2", category: "FURNITURE", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "cabinet", category: "FURNITURE", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
];
const ict: TestAsset[] = [
  { id: "desktop", category: "COMPUTER_EQUIPMENT", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "monitor-1", category: "COMPUTER_EQUIPMENT", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "monitor-2", category: "COMPUTER_EQUIPMENT", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "ups", category: "COMPUTER_EQUIPMENT", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "telephone", category: "OFFICE_EQUIPMENT", locationId: GM_OFFICE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "laptop", category: "COMPUTER_EQUIPMENT", locationId: null, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "mobile", category: "MOBILE_DEVICES", locationId: null, categoryDefinitionId: null, responsibleDepartmentId: null },
];
const elsewhere: TestAsset[] = [
  { id: "store-desk", category: "FURNITURE", locationId: STORE, categoryDefinitionId: null, responsibleDepartmentId: null },
  { id: "finance-printer", category: "OFFICE_EQUIPMENT", locationId: FINANCE, categoryDefinitionId: null, responsibleDepartmentId: null },
];
const ALL = [...furniture, ...ict, ...elsewhere];

function grant(partial: Partial<AssetGrant> & Pick<AssetGrant, "actions">): AssetGrant {
  return {
    id: partial.id ?? "g",
    source: partial.source ?? "user",
    organisationWide: false,
    categoryCodes: [],
    locationIds: [],
    managementGroupIds: [],
    departmentIds: [],
    ...partial,
  };
}

const FURNITURE_OFFICER = [
  grant({ id: "furn", actions: ["view", "register", "edit", "assign"], categoryCodes: ["FURNITURE"] }),
];
const ICT_OFFICER = [
  grant({
    id: "ict",
    actions: ["view", "register", "edit", "assign", "transfer"],
    // The telephone is office equipment that ICT also manages.
    categoryCodes: ["COMPUTER_EQUIPMENT", "MOBILE_DEVICES", "OFFICE_EQUIPMENT"],
  }),
];

/** Evaluates the subset of Prisma filters the scope compiler emits. */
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

function visible(grants: AssetGrant[], action: AssetAction = "view"): string[] {
  const where = assetScopeWhere(compileAssetScope(grants, action));
  return ALL.filter((asset) => matches(where, asset)).map((asset) => asset.id);
}

describe("asset scope — deny by default", () => {
  it("no grants: nothing, and the filter matches nothing", () => {
    expect(compileAssetScope([], "view")).toEqual({ kind: "none" });
    expect(visible([])).toEqual([]);
  });

  it("a grant without the action gives nothing for that action", () => {
    expect(visible(FURNITURE_OFFICER, "approve_disposal")).toEqual([]);
  });

  it("an unscoped grant that is not marked organisation-wide covers nothing", () => {
    const sloppy = [grant({ actions: ["view"] })];
    expect(compileAssetScope(sloppy, "view")).toEqual({ kind: "none" });
    expect(canActOnAsset(sloppy, "view", furniture[0])).toBe(false);
  });

  it("an empty action list covers nothing", () => {
    const empty = [grant({ actions: [], organisationWide: true })];
    expect(compileAssetScope(empty, "view")).toEqual({ kind: "none" });
  });
});

describe("scenario A — furniture and ICT officers share one office", () => {
  it("the furniture officer sees the five furniture items in the GM office (plus store furniture)", () => {
    const seen = visible(FURNITURE_OFFICER);
    expect(seen.filter((id) => furniture.some((a) => a.id === id))).toHaveLength(5);
    expect(seen).not.toContain("desktop");
    expect(seen).not.toContain("laptop");
    expect(seen.every((id) => ALL.find((a) => a.id === id)!.category === "FURNITURE")).toBe(true);
  });

  it("the ICT officer sees the seven ICT items and no furniture", () => {
    const seen = visible(ICT_OFFICER);
    expect(seen.filter((id) => ict.some((a) => a.id === id))).toHaveLength(7);
    expect(seen.some((id) => furniture.some((a) => a.id === id))).toBe(false);
  });

  it("an organisation-wide administrator sees all twelve GM-office items once", () => {
    const admin = permissionGrants({ can: (code) => code === "assets.view" });
    expect(compileAssetScope(admin, "view")).toEqual({ kind: "all" });
    const seen = visible(admin);
    expect(seen).toHaveLength(ALL.length);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("neither officer can act on the other's assets directly (scenario D)", () => {
    for (const asset of ict) {
      expect(canActOnAsset(FURNITURE_OFFICER, "view", asset)).toBe(false);
      expect(canActOnAsset(FURNITURE_OFFICER, "edit", asset)).toBe(false);
    }
    for (const asset of furniture) {
      expect(canActOnAsset(ICT_OFFICER, "view", asset)).toBe(false);
    }
  });
});

describe("rule 2 — every condition within one grant must match", () => {
  const finFurniture = [
    grant({ actions: ["view"], categoryCodes: ["FURNITURE"], locationIds: [GM_OFFICE] }),
  ];

  it("category and location together", () => {
    expect(visible(finFurniture).sort()).toEqual(furniture.map((a) => a.id).sort());
    expect(canActOnAsset(finFurniture, "view", elsewhere[0])).toBe(false);
  });

  it("a location-limited grant never matches an asset with no location", () => {
    const officeOnly = [grant({ actions: ["view"], locationIds: [GM_OFFICE] })];
    expect(visible(officeOnly)).not.toContain("laptop");
    expect(canActOnAsset(officeOnly, "view", ict[5])).toBe(false);
  });
});

describe("rule 3 — grants add up per action but never blend", () => {
  const mixed = [
    grant({ id: "a", actions: ["view"], categoryCodes: ["FURNITURE"] }),
    grant({ id: "b", actions: ["view", "edit"], categoryCodes: ["COMPUTER_EQUIPMENT"], locationIds: [GM_OFFICE] }),
  ];

  it("view is the union of both grants", () => {
    const seen = visible(mixed);
    expect(seen).toContain("store-desk");
    expect(seen).toContain("desktop");
    expect(seen).not.toContain("laptop");
  });

  it("edit comes only from the grant that has it", () => {
    expect(visible(mixed, "edit").sort()).toEqual(["desktop", "monitor-1", "monitor-2", "ups"].sort());
    expect(canActOnAsset(mixed, "edit", furniture[0])).toBe(false);
  });

  it("one unrestricted grant for the action makes the scope 'all'", () => {
    const withAdmin = [...mixed, grant({ id: "c", actions: ["view"], organisationWide: true })];
    expect(compileAssetScope(withAdmin, "view")).toEqual({ kind: "all" });
    expect(compileAssetScope(withAdmin, "edit").kind).toBe("some");
  });

  it("compiled filter and per-asset check always agree", () => {
    for (const grants of [FURNITURE_OFFICER, ICT_OFFICER, mixed]) {
      for (const action of ASSET_ACTIONS) {
        const where = assetScopeWhere(compileAssetScope(grants, action));
        for (const asset of ALL) {
          expect(matches(where, asset)).toBe(canActOnAsset(grants, action, asset));
        }
      }
    }
  });

  it("unknown future category codes match nothing rather than everything", () => {
    const future = [grant({ actions: ["view"], categoryCodes: ["HVAC"] })];
    expect(compileAssetScope(future, "view")).toEqual({ kind: "none" });
  });
});

describe("rule 5 — no moving assets into or out of reach", () => {
  it("reclassifying furniture as ICT needs edit on both sides", () => {
    const desk = furniture[0];
    const asIct = { ...desk, category: "COMPUTER_EQUIPMENT" };
    expect(canMoveAsset(FURNITURE_OFFICER, "edit", desk, asIct)).toBe(false);
    expect(canMoveAsset(ICT_OFFICER, "edit", desk, asIct)).toBe(false);
    expect(canMoveAsset([...FURNITURE_OFFICER, ...ICT_OFFICER], "edit", desk, asIct)).toBe(true);
  });

  it("a location-limited officer cannot move an asset to a location outside their grant", () => {
    const gmOnly = [grant({ actions: ["edit"], locationIds: [GM_OFFICE] })];
    const desk = furniture[0];
    expect(canMoveAsset(gmOnly, "edit", desk, { ...desk, locationId: STORE })).toBe(false);
    expect(canMoveAsset(gmOnly, "edit", elsewhere[0], { ...elsewhere[0], locationId: GM_OFFICE })).toBe(false);
  });
});

describe("delegation stays inside its parent", () => {
  const parent = grant({ actions: ["view", "edit"], categoryCodes: ["FURNITURE"] });

  it("narrower is fine", () => {
    expect(grantIsWithin(grant({ actions: ["view"], categoryCodes: ["FURNITURE"], locationIds: [GM_OFFICE] }), parent)).toBe(true);
  });

  it("extra actions, other categories, dropping a limit or going organisation-wide are not", () => {
    expect(grantIsWithin(grant({ actions: ["approve_disposal"], categoryCodes: ["FURNITURE"] }), parent)).toBe(false);
    expect(grantIsWithin(grant({ actions: ["view"], categoryCodes: ["COMPUTER_EQUIPMENT"] }), parent)).toBe(false);
    expect(grantIsWithin(grant({ actions: ["view"], locationIds: [GM_OFFICE] }), parent)).toBe(false);
    expect(grantIsWithin(grant({ actions: ["view"], organisationWide: true }), parent)).toBe(false);
  });

  it("anything narrower than an organisation-wide parent is fine", () => {
    const admin = grant({ actions: ["view", "edit"], organisationWide: true });
    expect(grantIsWithin(grant({ actions: ["view"], organisationWide: true }), admin)).toBe(true);
  });
});

describe("role permissions keep today's behaviour", () => {
  const caps = (codes: string[]) =>
    ({ can: (code: string) => codes.includes(code) }) as unknown as UserCapabilities;

  it("assets.manage is every action, everywhere", () => {
    const access = buildAssetAccess({
      capabilities: caps(["assets.manage"]),
      organizationId: "org",
      grants: permissionGrants(caps(["assets.manage"])),
    });
    for (const action of ASSET_ACTIONS) expect(access.canEverywhere(action)).toBe(true);
    expect(access.where("edit")).toEqual({});
  });

  it("assets.view is read, report, export and cost — nothing that changes data", () => {
    const access = buildAssetAccess({
      capabilities: caps(["assets.view"]),
      organizationId: "org",
      grants: permissionGrants(caps(["assets.view"])),
    });
    expect(access.canEverywhere("view")).toBe(true);
    expect(access.canEverywhere("view_cost")).toBe(true);
    expect(access.can("edit")).toBe(false);
    expect(access.can("assign")).toBe(false);
    expect(access.where("edit")).toEqual({ id: { in: [] } });
  });

  it("no asset permissions and no grants: no access at all", () => {
    const access = buildAssetAccess({ capabilities: caps([]), organizationId: "org", grants: [] });
    for (const action of ASSET_ACTIONS) expect(access.can(action)).toBe(false);
  });
});
