/**
 * Asset detail is three sections. Older in-page tab ids still resolve here
 * so `?tab=` and `?section=` bookmarks keep working.
 */
export const ASSET_DETAIL_SECTIONS = ["profile", "resources", "lifecycle"] as const;

export type AssetDetailSection = (typeof ASSET_DETAIL_SECTIONS)[number];

const LEGACY_TO_SECTION: Record<string, AssetDetailSection> = {
  profile: "profile",
  overview: "profile",
  specs: "profile",
  resources: "resources",
  documents: "resources",
  kit: "resources",
  lifecycle: "lifecycle",
  history: "lifecycle",
  custody: "lifecycle",
};

export function resolveAssetDetailSection(
  value: string | null | undefined,
): AssetDetailSection {
  if (!value) return "profile";
  return LEGACY_TO_SECTION[value.trim().toLowerCase()] ?? "profile";
}
