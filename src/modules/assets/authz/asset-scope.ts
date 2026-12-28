/**
 * Asset access scope — the one place grants turn into answers.
 *
 * Rules (docs/asset-platform/PHASE-1-ARCHITECTURE.md §6.2):
 *  1. Deny by default: no matching grant, no access (counts included).
 *  2. Within a grant, AND: the action is in the grant, and the asset's category,
 *     management group, location and responsible department are all inside
 *     the grant's scope. A location covers everything inside it (a building
 *     covers its rooms); a department covers its sub-departments.
 *  3. Across grants, OR per action. Grants are never blended into a wider one:
 *     "furniture anywhere" + "ICT in Room 301" does not give ICT anywhere.
 *  4. A grant with empty scope lists covers everything only when it is
 *     explicitly organisation-wide; otherwise it covers nothing.
 *  5. Changing an asset's scope (category, group, location, department) needs the action on both
 *     the before and the after, so nobody can move an asset into their reach.
 *
 * Pure: no database, no session. The server loader is `get-asset-access.ts`.
 */
import type { AssetCategory, Prisma } from "@/generated/prisma/client";

import type { AssetAction } from "@/src/modules/assets/authz/asset-actions";

export type AssetGrantSource = "permission" | "user" | "role" | "group" | "department";

export type AssetGrant = {
  /** Row id, or `permission:<code>` for grants derived from role permissions. */
  id: string;
  source: AssetGrantSource;
  actions: readonly AssetAction[];
  organisationWide: boolean;
  categoryCodes: readonly string[];
  locationIds: readonly string[];
  /** Management group ids. Empty = any. */
  managementGroupIds: readonly string[];
  /** Responsible department ids (with their sub-departments). Empty = any. */
  departmentIds: readonly string[];
};

/** The scope-relevant facts about one asset. */
export type AssetScopeFacts = {
  category: string;
  locationId: string | null;
  /** Required so no caller can forget it: the group comes from it. */
  categoryDefinitionId: string | null;
  /** Required for the same reason (slice 1d). */
  responsibleDepartmentId: string | null;
};

/**
 * How an asset's management group is found, without a join per check:
 * its category definition's group, or — for assets registered before
 * definitions existed — the group of the definition that stands for its
 * built-in category. Null group = no group (group-scoped grants miss it).
 */
export type AssetGroupIndex = {
  /** categoryDefinitionId → managementGroupId */
  definitionGroups: ReadonlyMap<string, string | null>;
  /** built-in category code → managementGroupId */
  legacyCategoryGroups: ReadonlyMap<string, string | null>;
  /** locationId → parent locationId (the physical tree, slice 1c). */
  locationParents?: ReadonlyMap<string, string | null>;
  /** departmentId → parent departmentId (slice 1d). */
  departmentParents?: ReadonlyMap<string, string | null>;
};

export const EMPTY_GROUP_INDEX: AssetGroupIndex = {
  definitionGroups: new Map(),
  legacyCategoryGroups: new Map(),
  locationParents: new Map(),
  departmentParents: new Map(),
};

type Parents = ReadonlyMap<string, string | null> | undefined;

/** True when `id` is one of `within` or sits under one of them. */
function isWithin(id: string, within: readonly string[], parents: Parents): boolean {
  const wanted = new Set(within);
  const seen = new Set<string>();
  let current: string | null | undefined = id;
  while (current && !seen.has(current)) {
    if (wanted.has(current)) return true;
    seen.add(current);
    current = parents?.get(current);
  }
  return false;
}

/** The ids and every id below them. */
function expandIds(ids: readonly string[], parents: Parents): string[] {
  const children = new Map<string, string[]>();
  for (const [id, parent] of parents ?? []) {
    if (parent) children.set(parent, [...(children.get(parent) ?? []), id]);
  }
  const out = new Set<string>();
  const stack = [...ids];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (out.has(next)) continue;
    out.add(next);
    stack.push(...(children.get(next) ?? []));
  }
  return [...out];
}

/** True when the location is one of `within` or inside one of them. */
export function locationIsWithin(locationId: string, within: readonly string[], index: AssetGroupIndex): boolean {
  return isWithin(locationId, within, index.locationParents);
}

/** The locations and every location inside them. */
export function expandLocationIds(ids: readonly string[], index: AssetGroupIndex): string[] {
  return expandIds(ids, index.locationParents);
}

/** True when the department is one of `within` or a sub-department of one. */
export function departmentIsWithin(departmentId: string, within: readonly string[], index: AssetGroupIndex): boolean {
  return isWithin(departmentId, within, index.departmentParents);
}

/** The departments and all their sub-departments. */
export function expandDepartmentIds(ids: readonly string[], index: AssetGroupIndex): string[] {
  return expandIds(ids, index.departmentParents);
}

export function effectiveGroupId(asset: AssetScopeFacts, index: AssetGroupIndex): string | null {
  if (asset.categoryDefinitionId) {
    return index.definitionGroups.get(asset.categoryDefinitionId) ?? null;
  }
  return index.legacyCategoryGroups.get(asset.category) ?? null;
}

export type AssetScope =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "some"; where: Prisma.AssetWhereInput };

const ASSET_CATEGORY_CODES: ReadonlySet<string> = new Set<AssetCategory>([
  "COMPUTER_EQUIPMENT",
  "MOBILE_DEVICES",
  "OFFICE_EQUIPMENT",
  "FURNITURE",
  "OTHER",
]);

export function isKnownCategoryCode(code: string): code is AssetCategory {
  return ASSET_CATEGORY_CODES.has(code);
}

/** True when the grant covers every asset (rule 4). */
export function grantIsUnrestricted(grant: AssetGrant): boolean {
  return (
    grant.organisationWide &&
    grant.categoryCodes.length === 0 &&
    grant.locationIds.length === 0 &&
    grant.managementGroupIds.length === 0 &&
    grant.departmentIds.length === 0
  );
}

/** False for a grant that can never match anything (rule 4). */
export function grantIsUsable(grant: AssetGrant): boolean {
  if (grant.actions.length === 0) return false;
  if (grantIsUnrestricted(grant)) return true;
  return (
    grant.categoryCodes.length > 0 ||
    grant.locationIds.length > 0 ||
    grant.managementGroupIds.length > 0 ||
    grant.departmentIds.length > 0
  );
}

export function grantCoversAsset(
  grant: AssetGrant,
  asset: AssetScopeFacts,
  index: AssetGroupIndex = EMPTY_GROUP_INDEX,
): boolean {
  if (!grantIsUsable(grant)) return false;
  if (grantIsUnrestricted(grant)) return true;
  if (grant.categoryCodes.length > 0 && !grant.categoryCodes.includes(asset.category)) {
    return false;
  }
  if (grant.locationIds.length > 0) {
    if (!asset.locationId || !locationIsWithin(asset.locationId, grant.locationIds, index)) {
      return false;
    }
  }
  if (grant.managementGroupIds.length > 0) {
    const groupId = effectiveGroupId(asset, index);
    if (!groupId || !grant.managementGroupIds.includes(groupId)) return false;
  }
  if (grant.departmentIds.length > 0) {
    if (
      !asset.responsibleDepartmentId ||
      !departmentIsWithin(asset.responsibleDepartmentId, grant.departmentIds, index)
    ) {
      return false;
    }
  }
  return true;
}

export function grantsForAction(
  grants: readonly AssetGrant[],
  action: AssetAction,
): AssetGrant[] {
  return grants.filter((grant) => grant.actions.includes(action) && grantIsUsable(grant));
}

/** Any grant at all for the action (decides whether a screen opens). */
export function hasAnyGrantFor(grants: readonly AssetGrant[], action: AssetAction): boolean {
  return grantsForAction(grants, action).length > 0;
}

/** True when the action is allowed on every asset in the organisation. */
export function hasUnrestrictedGrantFor(
  grants: readonly AssetGrant[],
  action: AssetAction,
): boolean {
  return grantsForAction(grants, action).some(grantIsUnrestricted);
}

/** Filter for "in no group": the assets no register holds yet. */
export function noGroupWhere(index: AssetGroupIndex): Prisma.AssetWhereInput {
  const grouped = [...index.definitionGroups].filter(([, groupId]) => groupId !== null).map(([id]) => id);
  const legacy = [...index.legacyCategoryGroups]
    .filter(([code, groupId]) => groupId !== null && isKnownCategoryCode(code))
    .map(([code]) => code as AssetCategory);
  return {
    OR: [
      { AND: [{ categoryDefinitionId: { not: null } }, { categoryDefinitionId: { notIn: grouped } }] },
      { categoryDefinitionId: null, category: { notIn: legacy } },
    ],
  };
}

/**
 * True when the action could be allowed on an asset in this category
 * somewhere: decides which categories a form offers. Location and department
 * are checked when it is saved.
 */
export function couldActInCategory(
  grants: readonly AssetGrant[],
  action: AssetAction,
  category: { category: string; categoryDefinitionId: string | null },
  index: AssetGroupIndex = EMPTY_GROUP_INDEX,
): boolean {
  return grantsForAction(grants, action).some((grant) => {
    if (grant.categoryCodes.length > 0 && !grant.categoryCodes.includes(category.category)) return false;
    if (grant.managementGroupIds.length === 0) return true;
    const groupId = effectiveGroupId({ ...category, locationId: null, responsibleDepartmentId: null }, index);
    return groupId !== null && grant.managementGroupIds.includes(groupId);
  });
}

/** Filter for "the asset's effective group is one of these" (see AssetGroupIndex). */
export function groupWhere(
  groupIds: readonly string[],
  index: AssetGroupIndex,
): Prisma.AssetWhereInput | null {
  const wanted = new Set(groupIds);
  const definitionIds = [...index.definitionGroups]
    .filter(([, groupId]) => groupId !== null && wanted.has(groupId))
    .map(([id]) => id);
  const legacy = [...index.legacyCategoryGroups]
    .filter(([code, groupId]) => groupId !== null && wanted.has(groupId) && isKnownCategoryCode(code))
    .map(([code]) => code as AssetCategory);
  const branches: Prisma.AssetWhereInput[] = [];
  if (definitionIds.length > 0) branches.push({ categoryDefinitionId: { in: definitionIds } });
  if (legacy.length > 0) branches.push({ categoryDefinitionId: null, category: { in: legacy } });
  if (branches.length === 0) return null;
  return branches.length === 1 ? branches[0] : { OR: branches };
}

function grantWhere(grant: AssetGrant, index: AssetGroupIndex): Prisma.AssetWhereInput | null {
  const conditions: Prisma.AssetWhereInput[] = [];
  if (grant.categoryCodes.length > 0) {
    const known = grant.categoryCodes.filter(isKnownCategoryCode);
    // Codes from later slices (configurable categories) match nothing today.
    if (known.length === 0) return null;
    conditions.push({ category: { in: known } });
  }
  if (grant.locationIds.length > 0) {
    conditions.push({ locationId: { in: expandLocationIds(grant.locationIds, index) } });
  }
  if (grant.managementGroupIds.length > 0) {
    const inGroups = groupWhere(grant.managementGroupIds, index);
    // Groups with no categories yet hold no assets.
    if (!inGroups) return null;
    conditions.push(inGroups);
  }
  if (grant.departmentIds.length > 0) {
    conditions.push({ responsibleDepartmentId: { in: expandDepartmentIds(grant.departmentIds, index) } });
  }
  if (conditions.length === 0) return null;
  return conditions.length === 1 ? conditions[0] : { AND: conditions };
}

export function compileAssetScope(
  grants: readonly AssetGrant[],
  action: AssetAction,
  index: AssetGroupIndex = EMPTY_GROUP_INDEX,
): AssetScope {
  const relevant = grantsForAction(grants, action);
  if (relevant.length === 0) return { kind: "none" };
  if (relevant.some(grantIsUnrestricted)) return { kind: "all" };

  const branches = relevant
    .map((grant) => grantWhere(grant, index))
    .filter((where): where is Prisma.AssetWhereInput => where !== null);
  if (branches.length === 0) return { kind: "none" };
  return {
    kind: "some",
    where: branches.length === 1 ? branches[0] : { OR: branches },
  };
}

/** Matches nothing, without a round trip special case. */
export const NO_ASSET_WHERE: Prisma.AssetWhereInput = { id: { in: [] } };

/** Prisma filter for a scope; AND it into every asset query. */
export function assetScopeWhere(scope: AssetScope): Prisma.AssetWhereInput {
  switch (scope.kind) {
    case "all":
      return {};
    case "none":
      return NO_ASSET_WHERE;
    case "some":
      return scope.where;
  }
}

export function canActOnAsset(
  grants: readonly AssetGrant[],
  action: AssetAction,
  asset: AssetScopeFacts,
  index: AssetGroupIndex = EMPTY_GROUP_INDEX,
): boolean {
  return grantsForAction(grants, action).some((grant) => grantCoversAsset(grant, asset, index));
}

/** Rule 5: a scope change needs the action on both sides. */
export function canMoveAsset(
  grants: readonly AssetGrant[],
  action: AssetAction,
  before: AssetScopeFacts,
  after: AssetScopeFacts,
  index: AssetGroupIndex = EMPTY_GROUP_INDEX,
): boolean {
  return (
    canActOnAsset(grants, action, before, index) && canActOnAsset(grants, action, after, index)
  );
}

/**
 * Delegation: the child may not add actions, widen scope or become
 * organisation-wide unless the parent already is.
 */
export function grantIsWithin(
  child: AssetGrant,
  parent: AssetGrant,
  index: AssetGroupIndex = EMPTY_GROUP_INDEX,
): boolean {
  if (!child.actions.every((action) => parent.actions.includes(action))) return false;
  if (grantIsUnrestricted(parent)) return true;
  if (child.organisationWide) return false;
  const narrows = (childList: readonly string[], parentList: readonly string[]) =>
    parentList.length === 0 ||
    (childList.length > 0 && childList.every((value) => parentList.includes(value)));
  return (
    narrows(child.categoryCodes, parent.categoryCodes) &&
    // A room inside the parent's building is narrower, too.
    (parent.locationIds.length === 0 ||
      (child.locationIds.length > 0 &&
        child.locationIds.every((id) => locationIsWithin(id, parent.locationIds, index)))) &&
    narrows(child.managementGroupIds, parent.managementGroupIds) &&
    // A sub-department of the parent's department is narrower, too.
    (parent.departmentIds.length === 0 ||
      (child.departmentIds.length > 0 &&
        child.departmentIds.every((id) => departmentIsWithin(id, parent.departmentIds, index))))
  );
}
