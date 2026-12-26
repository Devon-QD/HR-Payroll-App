"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

import { Toaster } from "@/components/ui/sonner";
import { installToastDurations, TOAST_DURATIONS } from "@/src/core/toast";
import { AuditClientMetadataBinder } from "@/src/components/audit/audit-client-metadata-binder";
import { UploadWarmUp } from "@/src/components/app/upload-warm-up";
import { AppShell } from "@/src/components/layout/app-shell";
import { ApplicationChromeProvider } from "@/src/core/providers/application-chrome-provider";
import type { OrgTheme } from "@/src/lib/theme/palettes";
import type { ApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import type { CurrentUser } from "@/src/modules/auth/data/get-current-user";
import {
  AuthProvider,
  type AuthCapabilities,
} from "@/src/modules/auth/context/auth-provider";
import { NotificationProvider } from "@/src/modules/notifications";
import { isPrintDocumentRoute } from "@/src/lib/is-print-document-route";
import type { ShellServerNav } from "@/src/config/app-modules";
import type { NavMode } from "@/src/lib/shell/shell-preferences";

// Errors stay until closed, warnings 10s (see TOAST_DURATIONS).
installToastDurations();

function isShellLessRoute(pathname: string) {
  return (
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname === "/privacy" ||
    pathname.startsWith("/privacy/") ||
    pathname === "/account/change-password" ||
    pathname.startsWith("/account/change-password/") ||
    pathname === "/setup" ||
    isPrintDocumentRoute(pathname)
  );
}

export function AppProviders({
  children,
  user,
  capabilities,
  chrome,
  theme,
  navMode,
  shellNav,
  gate,
}: {
  children: ReactNode;
  user: CurrentUser | null;
  capabilities: AuthCapabilities | null;
  chrome: ApplicationChrome;
  theme: OrgTheme;
  navMode: NavMode;
  shellNav: ShellServerNav;
  /** What the person must do before they go on, over the app but never over sign-in or a print view. */
  gate?: ReactNode;
}) {
  const pathname = usePathname();
  const printDocument = isPrintDocumentRoute(pathname);
  const shellLess = isShellLessRoute(pathname);

  return (
    <AuthProvider user={user} capabilities={capabilities}>
      <ApplicationChromeProvider chrome={chrome} theme={theme}>
        <NotificationProvider>
          <AuditClientMetadataBinder />
          {printDocument ? (
            // Marker for `html:has([data-print-document])`: print documents
            // keep the pre-theme tokens and fonts. `display: contents` keeps
            // the layout exactly as before.
            <div data-print-document className="contents">
              {children}
            </div>
          ) : shellLess ? (
            children
          ) : (
            <>
              <AppShell initialNavMode={navMode} serverNav={shellNav}>
                {children}
              </AppShell>
              {gate}
              <UploadWarmUp />
            </>
          )}
          <Toaster
            position="top-right"
            richColors
            closeButton
            duration={TOAST_DURATIONS.success}
          />
        </NotificationProvider>
      </ApplicationChromeProvider>
    </AuthProvider>
  );
}
