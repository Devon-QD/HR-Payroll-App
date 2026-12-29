/**
 * The asset page's tabs: Overview, History, Purchase and Documents. Who had
 * it and stock counts are folded parts of History, and pairing is a folded part
 * of Overview; their older tab names still land there, opened.
 */
export const ASSET_DETAIL_SECTIONS = ["overview", "history", "financials", "documents"] as const;

export type AssetDetailSection = (typeof ASSET_DETAIL_SECTIONS)[number];

/** A folded part of a tab that a link can open. */
export type AssetDetailFold = "custody" | "verification" | "kit";

/** What a link or button may point at: a tab, or a folded part of one. */
export type AssetDetailTarget = AssetDetailSection | AssetDetailFold;

export const ASSET_DETAIL_SECTION_LABELS: Record<AssetDetailSection, string> = {
  overview: "Overview",
  history: "History",
  financials: "Purchase",
  documents: "Documents",
};

export const ASSET_DETAIL_TARGET_LABELS: Record<AssetDetailTarget, string> = {
  ...ASSET_DETAIL_SECTION_LABELS,
  custody: "Who had it",
  verification: "Stock counts",
  kit: "Pairing",
};

const FOLD_SECTION: Record<AssetDetailFold, AssetDetailSection> = {
  custody: "history",
  verification: "history",
  kit: "overview",
};

/** What a self-service (ESS) viewer may open: no other custodians, cost or audit trail. */
export const SELF_SERVICE_SECTIONS: readonly AssetDetailSection[] = ["overview"];

const NAMES: Record<string, AssetDetailTarget> = {
  overview: "overview",
  profile: "overview",
  specs: "overview",
  custody: "custody",
  lifecycle: "custody",
  kit: "kit",
  financials: "financials",
  finance: "financials",
  verification: "verification",
  documents: "documents",
  resources: "documents",
  history: "history",
};

/** `?section=` or an older `?tab=` as the part of the page it means. */
export function resolveAssetDetailTarget(value: string | null | undefined): AssetDetailTarget {
  return (value && NAMES[value.trim().toLowerCase()]) || "overview";
}

/** The tab to show and the folded part to open. Self-service has the Overview only. */
export function assetDetailPlace(target: AssetDetailTarget, isSelfService: boolean): { section: AssetDetailSection; fold: AssetDetailFold | null } {
  const fold = target in FOLD_SECTION ? (target as AssetDetailFold) : null;
  const section = fold ? FOLD_SECTION[fold] : (target as AssetDetailSection);
  return isSelfService && !SELF_SERVICE_SECTIONS.includes(section) ? { section: "overview", fold: null } : { section, fold };
}
