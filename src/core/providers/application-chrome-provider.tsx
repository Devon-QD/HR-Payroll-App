"use client";

import { createContext, useContext, type ReactNode } from "react";

import { appConfig } from "@/src/config/app.config";
import { DEFAULT_BRAND_ACCENT } from "@/src/lib/theme/brand-accent";
import { DEFAULT_ORG_THEME, type OrgTheme } from "@/src/lib/theme/palettes";
import type { ApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";

const ApplicationChromeContext = createContext<ApplicationChrome>({
  displayName: appConfig.displayName,
  shortName: appConfig.shortName,
  organizationName: appConfig.organizationName,
  organizationCode: appConfig.shortName,
  brandAccent: DEFAULT_BRAND_ACCENT,
  logoVersion: null,
  logoOnTile: false,
  environmentLabel: null,
  registry: { enabled: false, label: "Registry" },
  recordDeletionAllowed: true,
});

const OrgThemeContext = createContext<OrgTheme>(DEFAULT_ORG_THEME);

/**
 * Organisation chrome + colour theme. The theme itself is applied on the
 * server (`<html data-theme>` in the root layout, custom tokens via
 * `OrgBranding`); this context only lets client UI read it.
 */
export function ApplicationChromeProvider({
  children,
  chrome,
  theme = DEFAULT_ORG_THEME,
}: {
  children: ReactNode;
  chrome: ApplicationChrome;
  theme?: OrgTheme;
}) {
  return (
    <ApplicationChromeContext.Provider value={chrome}>
      <OrgThemeContext.Provider value={theme}>{children}</OrgThemeContext.Provider>
    </ApplicationChromeContext.Provider>
  );
}

export function useOrgTheme(): OrgTheme {
  return useContext(OrgThemeContext);
}

export function useApplicationChrome(): ApplicationChrome {
  return useContext(ApplicationChromeContext);
}

/**
 * Settings → Security switches → "Allow deleting entries made in error".
 * When off, Delete buttons render nothing (the server refuses as well).
 */
export function useRecordDeletionAllowed(): boolean {
  return useContext(ApplicationChromeContext).recordDeletionAllowed !== false;
}
