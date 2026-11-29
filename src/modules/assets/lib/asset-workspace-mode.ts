/**
 * Presentation-only density for the asset module.
 * Standard is the first-visit default. Advanced reveals extra columns and
 * real aggregates; it does not change data, routes, or permissions.
 * The on-screen label is Standard (not Basic) to match existing product language.
 */
export const ASSET_WORKSPACE_MODE_STORAGE_KEY = "turhc.assets.workspaceMode";

export const ASSET_WORKSPACE_MODES = ["standard", "advanced"] as const;

export type AssetWorkspaceMode = (typeof ASSET_WORKSPACE_MODES)[number];

export function parseAssetWorkspaceMode(
  value: string | null | undefined,
): AssetWorkspaceMode {
  return value === "advanced" ? "advanced" : "standard";
}
