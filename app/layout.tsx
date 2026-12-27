import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { Geist_Mono, Inter, Manrope, Plus_Jakarta_Sans } from "next/font/google";

import { cn } from "@/lib/utils";
import { KeepDisplayChoices } from "@/src/components/layout/keep-display-choices";
import { OrgBranding } from "@/src/components/layout/org-branding";
import { appConfig } from "@/src/config/app.config";
import { AppProviders } from "@/src/core/providers/app-providers";
import { getAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { getMotionMode } from "@/src/modules/appearance/data/get-motion-mode";
import { MOTION_COOKIE, MOTION_SCRIPT, parseMotionPreference } from "@/src/lib/theme/motion";
import { parseDisplayChoices } from "@/src/lib/theme/display-choices";
import { getOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { getSessionContext } from "@/src/modules/auth/data/get-session-context";
import { DutyGateLoader } from "@/src/modules/hr/components/duty-gate-loader";
import { getScopedAssetNavPermissions } from "@/src/modules/assets/authz/get-asset-access";
import {
  COLOR_SCHEME_COOKIE,
  COLOR_SCHEME_SCRIPT,
  parseColorScheme,
} from "@/src/lib/theme/color-scheme";

import "./globals.css";
import { DENSITY_COOKIE, parseDensity } from "@/src/lib/theme/density";
import { NAV_MODE_COOKIE, parseNavMode } from "@/src/lib/shell/shell-preferences";
import { getShellServerNav } from "@/src/modules/shell/data/get-shell-server-nav";

// Variable fonts — omit `weight` (arrays break Turbopack: "exactly one entry").
// Inter is the UI typeface (owner decision Q10) for body and headings. It
// sits behind Segoe UI Variable in --font-sans (globals.css), so Windows 11
// gets its native face and every other platform gets Inter.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

// Manrope + Plus Jakarta stay only for print documents, which must look
// exactly as before (see `html:has([data-print-document])` in globals.css).
// Not preloaded: most pages never use them.
const manrope = Manrope({
  variable: "--font-legacy-sans",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-legacy-heading",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f6f8",
};

export async function generateMetadata(): Promise<Metadata> {
  const { chrome } = await getSessionContext();
  // App screens carry the product name only; a test server is marked.
  const titleBase = chrome.environmentLabel
    ? `${chrome.displayName} (${chrome.environmentLabel})`
    : chrome.displayName;

  return {
    title: {
      default: titleBase,
      template: `%s · ${titleBase}`,
    },
    description: appConfig.description,
    // Added to a phone's home screen, it opens like an app.
    appleWebApp: { capable: true, title: titleBase, statusBarStyle: "default" },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const [{ user, capabilities, chrome }, orgTheme, areaColours, motionMode, cookieStore] = await Promise.all([
    getSessionContext(),
    getOrgTheme(),
    getAreaColours(),
    getMotionMode(),
    cookies(),
  ]);
  // What this person chose follows them; until they choose, this browser's cookies decide.
  const chosen = parseDisplayChoices(user?.homeLayout?.displayChoices);
  const motionPreference = chosen.motion ?? parseMotionPreference(cookieStore.get(MOTION_COOKIE)?.value);
  const colorScheme = chosen.scheme ?? parseColorScheme(cookieStore.get(COLOR_SCHEME_COOKIE)?.value);
  const density = chosen.density ?? parseDensity(cookieStore.get(DENSITY_COOKIE)?.value);
  const navMode = parseNavMode(cookieStore.get(NAV_MODE_COOKIE)?.value);

  // The organisation palette and the user's light/dark choice are rendered
  // on the server, so the first paint already has the right colours.
  // "system" is resolved by the inline script before paint; it may add
  // `dark` to <html>, hence suppressHydrationWarning (that element only).
  // Scoped asset grants are not role permissions; give the client nav a
  // marker so the Assets entry appears. UI only: the server never reads it.
  const [scopedNavPermissions, shellNav] = await Promise.all([
    capabilities && !capabilities.canAny("assets.view", "assets.manage")
      ? getScopedAssetNavPermissions()
      : Promise.resolve([] as string[]),
    // Navigation facts only the server knows (asset grants, direct reports).
    getShellServerNav(capabilities),
  ]);

  return (
    <html
      lang="en"
      data-theme={orgTheme.palette}
      data-area-colours={areaColours.enabled ? "on" : "off"}
      data-color-scheme={colorScheme}
      data-density={density}
      data-motion-mode={motionMode}
      data-motion-preference={motionPreference}
      data-reduce-motion={motionPreference === "off" ? "" : undefined}
      suppressHydrationWarning
      className={cn(
        inter.variable,
        manrope.variable,
        geistMono.variable,
        plusJakarta.variable,
        colorScheme === "dark" && "dark",
        "h-full antialiased",
      )}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: MOTION_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <KeepDisplayChoices scheme={chosen.scheme} density={chosen.density} motion={chosen.motion} />
        <OrgBranding theme={orgTheme} areaColours={areaColours} />
        <AppProviders
          user={user}
          chrome={chrome}
          theme={orgTheme}
          navMode={navMode}
          shellNav={shellNav}
          gate={<Suspense fallback={null}><DutyGateLoader /></Suspense>}
          capabilities={
            capabilities
              ? {
                  permissions: [...capabilities.permissions, ...scopedNavPermissions],
                  roleCodes: capabilities.roleCodes,
                  employeeId: capabilities.employeeId,
                  isSystemAdmin: capabilities.isSystemAdmin,
                  isHrAdmin: capabilities.isHrAdmin,
                  isEmployeeOnly: capabilities.isEmployeeOnly,
                }
              : null
          }
        >
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
