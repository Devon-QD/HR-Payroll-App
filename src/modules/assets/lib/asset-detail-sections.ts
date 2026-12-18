/**
 * Asset detail tabs (enterprise phase D): Overview, Custody, Supplies (only
 * for machines that take consumables), Financials, Verification, Documents
 * and History. Older section and tab ids still
 * resolve here so `?section=` and `?tab=` bookmarks keep working.
 */
export const ASSET_DETAIL_SECTIONS = ["overview", "custody", "consumables", "financials", "verification", "documents", "history"] as const;

export type AssetDetailSection = (typeof ASSET_DETAIL_SECTIONS)[number];

export const ASSET_DETAIL_SECTION_LABELS: Record<AssetDetailSection, string> = {
  overview: "Overview",
  custody: "Custody",
  consumables: "Supplies",
  financials: "Financials",
  verification: "Verification",
  documents: "Documents",
  history: "History",
};

/** What a self-service (ESS) viewer may open: no other custodians, cost or audit trail. */
export const SELF_SERVICE_SECTIONS: readonly AssetDetailSection[] = ["overview"];

const LEGACY_TO_SECTION: Record<string, AssetDetailSection> = {
  overview: "overview",
  profile: "overview",
  specs: "overview",
  custody: "custody",
  lifecycle: "custody",
  kit: "custody",
  consumables: "consumables",
  supplies: "consumables",
  toner: "consumables",
  financials: "financials",
  finance: "financials",
  verification: "verification",
  documents: "documents",
  resources: "documents",
  history: "history",
};

export function resolveAssetDetailSection(value: string | null | undefined): AssetDetailSection {
  if (!value) return "overview";
  return LEGACY_TO_SECTION[value.trim().toLowerCase()] ?? "overview";
}

/** The section a viewer actually sees (self-service falls back to Overview). */
export function visibleAssetDetailSection(section: AssetDetailSection, isSelfService: boolean): AssetDetailSection {
  return isSelfService && !SELF_SERVICE_SECTIONS.includes(section) ? "overview" : section;
}
