import { productBrand } from "@/src/config/brand";
import { APP_TIME_ZONE } from "@/src/lib/today";

/**
 * Build-time defaults for product chrome.
 * Live sidebar/org branding resolves via getApplicationChrome()
 * (Organization), not these hardcoded values.
 */
export const appConfig = {
  /** Internal platform codename — not typically shown to end users */
  codename: "Q-NXUS",
  /** Primary product/software name (not the customer organization). See src/config/brand.ts. */
  displayName: productBrand.name,
  /** Fallback owning organization when DB org is missing */
  organizationName: "Organization",
  /** Compact fallback when org short name / code are unavailable */
  shortName: "Org",
  /** Default browser metadata description */
  description: `${productBrand.name} — ${productBrand.tagline.toLowerCase()} by ${productBrand.company}.`,
  /** From package.json, stamped at build time by next.config.ts. */
  version: process.env.NEXT_PUBLIC_APP_VERSION ?? "dev",
  /** Short git commit of this build ("unknown" when built without git). */
  buildCommit: process.env.NEXT_PUBLIC_BUILD_COMMIT ?? "unknown",
  /** ISO timestamp of when this build was made. */
  buildTime: process.env.NEXT_PUBLIC_BUILD_TIME ?? "",
  /** Copyright holder shown in the product footer. */
  copyrightHolder: productBrand.company,
  /** The product footer links here (opens in a new tab). */
  copyrightUrl: productBrand.companyUrl,
} as const;

export type AppConfig = typeof appConfig;

/** e.g. "v0.8.0 · b92b7e0" — compare the commit with GitHub to spot stale builds. */
export function buildLabel(): string {
  return formatBuildLabel(appConfig.version, appConfig.buildCommit);
}

/**
 * "v0.11.0 · ab11194" for a git build; just "v0.11.0" when the commit is
 * unknown or is the release tag itself (Portainer builds have no .git, so
 * the commit falls back to release.json's tag and would repeat the version).
 */
export function formatBuildLabel(version: string, commit: string | undefined | null): string {
  const label = `v${version}`;
  const c = commit?.trim();
  if (!c || c === "unknown" || c === label || c === version || c.startsWith(`${label}-`)) {
    return label;
  }
  return `${label} · ${c}`;
}

/** Longer description for tooltips and diagnostics. */
export function buildDescription(): string {
  const built = appConfig.buildTime
    ? new Date(appConfig.buildTime).toLocaleString("en-TT", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: APP_TIME_ZONE,
      })
    : "unknown time";
  return `Version ${appConfig.version}, commit ${appConfig.buildCommit}, built ${built}`;
}
