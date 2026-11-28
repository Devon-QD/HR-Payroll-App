"use client";

import { createContext, useContext, type ReactNode } from "react";

import { appConfig } from "@/src/config/app.config";
import { DEFAULT_BRAND_ACCENT } from "@/src/lib/theme/brand-accent";
import type { ApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";

const ApplicationChromeContext = createContext<ApplicationChrome>({
  displayName: appConfig.displayName,
  shortName: appConfig.shortName,
  organizationName: appConfig.organizationName,
  organizationCode: appConfig.shortName,
  brandAccent: DEFAULT_BRAND_ACCENT,
});

export function ApplicationChromeProvider({
  children,
  chrome,
}: {
  children: ReactNode;
  chrome: ApplicationChrome;
}) {
  return (
    <ApplicationChromeContext.Provider value={chrome}>
      {children}
    </ApplicationChromeContext.Provider>
  );
}

export function useApplicationChrome(): ApplicationChrome {
  return useContext(ApplicationChromeContext);
}
