/**
 * The signed-in user's asset access, built from grants (pure). The server
 * loader that fills it is `get-asset-access.ts`.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  LEGACY_PERMISSION_ACTIONS,
  type AssetAction,
} from "@/src/modules/assets/authz/asset-actions";
import {
  assetScopeWhere,
  canActOnAsset,
  canMoveAsset,
  couldActInCategory,
  compileAssetScope,
  hasAnyGrantFor,
  hasUnrestrictedGrantFor,
  EMPTY_GROUP_INDEX,
  type AssetGrant,
  type AssetGroupIndex,
  type AssetScope,
  type AssetScopeFacts,
} from "@/src/modules/assets/authz/asset-scope";

/** The signed-in user's asset access for this request. */
export type AssetAccess = {
  capabilities: UserCapabilities;
  organizationId: string;
  grants: readonly AssetGrant[];
  groups: AssetGroupIndex;
  /** A register they were given looks after some of the stock (shows Inventory; never an access check). */
  registerStock?: boolean;
  /** Any grant for the action (opens the screen; rows are still filtered). */
  can: (action: AssetAction) => boolean;
  /** The action is allowed on every asset in the organisation. */
  canEverywhere: (action: AssetAction) => boolean;
  scope: (action: AssetAction) => AssetScope;
  /** Prisma filter to AND into any asset query for the action. */
  where: (action: AssetAction) => Prisma.AssetWhereInput;
  canOn: (action: AssetAction, asset: AssetScopeFacts) => boolean;
  /** The action could be allowed on an asset in this category (which categories a form offers). */
  canInCategory: (action: AssetAction, category: { category: string; categoryDefinitionId: string | null }) => boolean;
  canMove: (action: AssetAction, before: AssetScopeFacts, after: AssetScopeFacts) => boolean;
};

/** Grants derived from the role permissions the user already holds. */
export function permissionGrants(capabilities: Pick<UserCapabilities, "can">): AssetGrant[] {
  return Object.entries(LEGACY_PERMISSION_ACTIONS)
    .filter(([code]) => capabilities.can(code))
    .map(([code, actions]) => ({
      id: `permission:${code}`,
      source: "permission" as const,
      actions,
      organisationWide: true,
      categoryCodes: [],
      locationIds: [],
      managementGroupIds: [],
      departmentIds: [],
    }));
}

export function buildAssetAccess(input: {
  capabilities: UserCapabilities;
  organizationId: string;
  grants: readonly AssetGrant[];
  groups?: AssetGroupIndex;
  registerStock?: boolean;
}): AssetAccess {
  const { grants } = input;
  const groups = input.groups ?? EMPTY_GROUP_INDEX;
  const scopes = new Map<AssetAction, AssetScope>();
  const scope = (action: AssetAction) => {
    let compiled = scopes.get(action);
    if (!compiled) {
      compiled = compileAssetScope(grants, action, groups);
      scopes.set(action, compiled);
    }
    return compiled;
  };
  return {
    ...input,
    groups,
    can: (action) => hasAnyGrantFor(grants, action),
    canEverywhere: (action) => hasUnrestrictedGrantFor(grants, action),
    scope,
    where: (action) => assetScopeWhere(scope(action)),
    canOn: (action, asset) => canActOnAsset(grants, action, asset, groups),
    canInCategory: (action, category) => couldActInCategory(grants, action, category, groups),
    canMove: (action, before, after) => canMoveAsset(grants, action, before, after, groups),
  };
}
