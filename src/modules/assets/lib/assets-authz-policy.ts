/**
 * Assets capability policy (deny-path reference for A1-01 / A1-10 / A3-06).
 * Mutations use requireActor("assets.manage"); pages use requireAssets*;
 * ESS uses people.profile.view_own + assignedEmployeeId scope only.
 * ESS receipt ack / damage: people.profile.view_own + open own custody
 * (see ess-asset-actions-policy.ts) — never assets.manage.
 */

export const ASSETS_REGISTER_CAPABILITIES = [
  "assets.view",
  "assets.manage",
] as const;

export const ASSETS_MUTATION_CAPABILITY = "assets.manage" as const;

export const ASSETS_ESS_CAPABILITY = "people.profile.view_own" as const;

export type AssetsSurface =
  | "register"
  | "detail"
  | "export"
  | "mutate"
  | "ess_list"
  | "ess_detail";

export function requiredCapabilitiesForSurface(
  surface: AssetsSurface,
): readonly string[] {
  switch (surface) {
    case "register":
    case "detail":
    case "export":
      return ASSETS_REGISTER_CAPABILITIES;
    case "mutate":
      return [ASSETS_MUTATION_CAPABILITY];
    case "ess_list":
    case "ess_detail":
      return [ASSETS_ESS_CAPABILITY];
  }
}

/** True when the actor may open the HR register / export / staff detail. */
export function canAccessAssetsRegister(canAny: (...codes: string[]) => boolean): boolean {
  return canAny(...ASSETS_REGISTER_CAPABILITIES);
}

/** True when the actor may mutate custody / register rows. */
export function canMutateAssets(can: (code: string) => boolean): boolean {
  return can(ASSETS_MUTATION_CAPABILITY);
}

/**
 * ESS detail is allowed only for the caller's own currently assigned asset.
 * Staff with assets.view use /assets/[id] (org-scoped), not this path.
 */
export function canAccessEssAssetDetail(input: {
  hasProfileViewOwn: boolean;
  sessionEmployeeId: string | null | undefined;
  assetAssignedEmployeeId: string | null | undefined;
}): boolean {
  if (!input.hasProfileViewOwn || !input.sessionEmployeeId) {
    return false;
  }
  return input.assetAssignedEmployeeId === input.sessionEmployeeId;
}

export function exportAccessStatus(input: {
  featureEnabled: boolean;
  authenticated: boolean;
  canViewOrManage: boolean;
}): 200 | 401 | 403 | 404 {
  if (!input.featureEnabled) return 404;
  if (!input.authenticated) return 401;
  if (!input.canViewOrManage) return 403;
  return 200;
}
