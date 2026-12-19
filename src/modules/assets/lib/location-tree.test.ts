import { describe, expect, it } from "vitest";

import {
  assetScopeWhere,
  canActOnAsset,
  compileAssetScope,
  grantIsWithin,
  type AssetGrant,
  type AssetGroupIndex,
} from "@/src/modules/assets/authz/asset-scope";
import {
  findDuplicateLocations,
  locationAncestry,
  locationMergeBlocker,
  locationNameAsOf,
  locationPathLabel,
  locationSubtree,
  locationTreeOrder,
  locationWouldCreateCycle,
  normalizeLocationName,
  resolveLocationRedirect,
  roomNumbers,
  type LocationNode,
} from "@/src/modules/assets/lib/location-tree";

const loc = (id: string, name: string, parentId: string | null, extra: Partial<LocationNode> = {}): LocationNode => ({
  id,
  name,
  parentId,
  code: id.toUpperCase(),
  kind: null,
  status: "ACTIVE",
  ...extra,
});

// Old HQ › Floor 3 › Room 301 / Conference Room;  New Tower › Level 8 › Conference Room / Suite 8A
const nodes: LocationNode[] = [
  loc("hq", "Old HQ", null),
  loc("hq-3", "Floor 3", "hq"),
  loc("r301", "Room 301", "hq-3"),
  loc("hq-conf", "Conference Room", "hq-3"),
  loc("tower", "New Tower", null),
  loc("t-8", "Level 8", "tower"),
  loc("t-conf", "Conference Room", "t-8"),
  loc("s8a", "Suite 8A", "t-8"),
  loc("closet", "Store closet", "hq-3", { status: "INACTIVE" }),
];

describe("tree", () => {
  it("shows the full path, because names repeat across buildings", () => {
    expect(locationPathLabel("hq-conf", nodes)).toBe("Old HQ › Floor 3 › Conference Room");
    expect(locationPathLabel("t-conf", nodes)).toBe("New Tower › Level 8 › Conference Room");
    expect(locationAncestry("r301", nodes).map((n) => n.id)).toEqual(["hq", "hq-3", "r301"]);
  });

  it("a building's subtree holds its floors and rooms", () => {
    expect([...locationSubtree("hq", nodes)].sort()).toEqual(["closet", "hq", "hq-3", "hq-conf", "r301"]);
  });

  it("refuses to put a place inside itself or its own rooms", () => {
    expect(locationWouldCreateCycle("hq", "r301", nodes)).toBe(true);
    expect(locationWouldCreateCycle("hq", "hq", nodes)).toBe(true);
    expect(locationWouldCreateCycle("r301", "t-8", nodes)).toBe(false);
  });

  it("orders depth-first by name", () => {
    expect(locationTreeOrder(nodes).map((n) => `${n.depth}:${n.id}`)).toEqual([
      "0:tower",
      "1:t-8",
      "2:t-conf",
      "2:s8a",
      "0:hq",
      "1:hq-3",
      "2:hq-conf",
      "2:r301",
      "2:closet",
    ]);
  });
});

describe("names", () => {
  it("normalises spelling differences", () => {
    expect(normalizeLocationName("  Rm. 301 ")).toBe("room 301");
    expect(normalizeLocationName("GM’s Office")).toBe("gms office");
    expect(normalizeLocationName("Room No. 301")).toBe("room 301");
    expect(roomNumbers("Suite 8A, Level 8")).toEqual(["8a", "8"]);
  });

  it("knows the name in use on a date", () => {
    const history = [
      { name: "Room 204", effectiveFrom: "2020-01-01T00:00:00Z", effectiveUntil: "2026-07-01T00:00:00Z" },
      { name: "Finance Suite B", effectiveFrom: "2026-07-01T00:00:00Z", effectiveUntil: null },
    ];
    expect(locationNameAsOf("Finance Suite B", history, new Date("2025-03-01"))).toBe("Room 204");
    expect(locationNameAsOf("Finance Suite B", history, new Date("2026-08-01"))).toBe("Finance Suite B");
    expect(locationNameAsOf("Finance Suite B", history, new Date("2019-01-01"))).toBe("Room 204");
    expect(locationNameAsOf("Never renamed", [], new Date("2019-01-01"))).toBe("Never renamed");
  });
});

describe("duplicate detection (same parent only)", () => {
  it("same name, alias, former name or room number on the same floor", () => {
    expect(findDuplicateLocations({ name: "rm 301", parentId: "hq-3" }, nodes).map((d) => d.reason)).toEqual([
      "same name",
    ]);
    expect(
      findDuplicateLocations({ name: "GM office", parentId: "hq-3" }, nodes, [{ locationId: "r301", alias: "GM Office" }]),
    ).toEqual([{ id: "r301", path: "Old HQ › Floor 3 › Room 301", reason: "matches an alias" }]);
    expect(
      findDuplicateLocations({ name: "Room 204", parentId: "hq-3" }, nodes, [], [
        { locationId: "hq-conf", name: "Room 204", effectiveFrom: "2020-01-01", effectiveUntil: "2025-01-01" },
      ])[0]?.reason,
    ).toBe("matches a former name");
    expect(findDuplicateLocations({ name: "Office 301", parentId: "hq-3" }, nodes)[0]?.reason).toBe("same room number");
  });

  it("a conference room on another floor is not a duplicate, and a rename ignores itself", () => {
    expect(findDuplicateLocations({ name: "Conference Room", parentId: "t-8" }, nodes).map((d) => d.id)).toEqual([
      "t-conf",
    ]);
    expect(findDuplicateLocations({ name: "Conference Room", parentId: "t-8", excludeId: "t-conf" }, nodes)).toEqual([]);
  });

  it("a retired record still counts (re-creating it is the classic duplicate)", () => {
    expect(findDuplicateLocations({ name: "Store Closet", parentId: "hq-3" }, nodes)[0]?.id).toBe("closet");
  });
});

describe("merge", () => {
  it("blocks self, missing, inactive targets, already merged and keeping a room inside the duplicate", () => {
    expect(locationMergeBlocker("r301", "r301", nodes)).toContain("different");
    expect(locationMergeBlocker("r301", "gone", nodes)).toContain("couldn't find");
    expect(locationMergeBlocker("r301", "closet", nodes)).toContain("active");
    expect(locationMergeBlocker("hq-3", "r301", nodes)).toContain("inside");
    expect(locationMergeBlocker("r301", "hq-conf", [...nodes.filter((n) => n.id !== "r301"), loc("r301", "Room 301", "hq-3", { status: "ARCHIVED" })])).toContain("already");
    expect(locationMergeBlocker("r301", "hq-conf", nodes)).toBeNull();
  });

  it("old ids follow redirects to the survivor", () => {
    const redirects = new Map([
      ["a", "b"],
      ["b", "c"],
    ]);
    expect(resolveLocationRedirect("a", redirects)).toBe("c");
    expect(resolveLocationRedirect("x", redirects)).toBe("x");
    expect(resolveLocationRedirect("a", new Map([["a", "b"], ["b", "a"]]))).toBe("a");
  });
});

describe("location grants cover everything inside the location", () => {
  const index: AssetGroupIndex = {
    definitionGroups: new Map(),
    legacyCategoryGroups: new Map(),
    locationParents: new Map(nodes.map((n) => [n.id, n.parentId])),
  };
  const grant = (partial: Partial<AssetGrant> & Pick<AssetGrant, "actions">): AssetGrant => ({
    id: "g",
    source: "user",
    organisationWide: false,
    categoryCodes: [],
    locationIds: [],
    managementGroupIds: [],
    departmentIds: [],
    ...partial,
  });
  const asset = (locationId: string | null) => ({ category: "FURNITURE", locationId, categoryDefinitionId: null, responsibleDepartmentId: null });
  const hqOfficer = [grant({ actions: ["view"], locationIds: ["hq"] })];

  it("a building grant reaches its rooms, not the other building", () => {
    expect(canActOnAsset(hqOfficer, "view", asset("r301"), index)).toBe(true);
    expect(canActOnAsset(hqOfficer, "view", asset("hq"), index)).toBe(true);
    expect(canActOnAsset(hqOfficer, "view", asset("s8a"), index)).toBe(false);
    expect(canActOnAsset(hqOfficer, "view", asset(null), index)).toBe(false);
  });

  it("the compiled filter lists the whole subtree", () => {
    const where = assetScopeWhere(compileAssetScope(hqOfficer, "view", index)) as { locationId: { in: string[] } };
    expect([...where.locationId.in].sort()).toEqual(["closet", "hq", "hq-3", "hq-conf", "r301"]);
  });

  it("a delegation may name a room inside the parent's building, not another building", () => {
    const parent = grant({ actions: ["view"], locationIds: ["hq"] });
    expect(grantIsWithin(grant({ actions: ["view"], locationIds: ["r301"] }), parent, index)).toBe(true);
    expect(grantIsWithin(grant({ actions: ["view"], locationIds: ["s8a"] }), parent, index)).toBe(false);
  });
});
