/**
 * Build-time defaults for product chrome.
 * Live sidebar/org branding resolves via getApplicationChrome()
 * (Organization), not these hardcoded values.
 */
export const appConfig = {
  /** Internal platform codename — not typically shown to end users */
  codename: "Q-NXUS",
  /** Primary product/software name (not the customer organization) */
  displayName: "Workforce Hub",
  /** Fallback owning organization when DB org is missing */
  organizationName: "Organization",
  /** Compact fallback when org short name / code are unavailable */
  shortName: "Org",
  /** Default browser metadata description */
  description:
    "Modular enterprise platform for human resources, payroll, and operations.",
  /** Sidebar version label (keep in sync with package.json). */
  version: "0.7.6",
  /** Copyright holder shown in sidebar footer. */
  copyrightHolder: "Devon Dumas",
} as const;

export type AppConfig = typeof appConfig;
