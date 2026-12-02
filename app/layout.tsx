import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Geist_Mono, Inter, Manrope, Plus_Jakarta_Sans } from "next/font/google";

import { cn } from "@/lib/utils";
import { OrgBranding } from "@/src/components/layout/org-branding";
import { appConfig } from "@/src/config/app.config";
import { AppProviders } from "@/src/core/providers/app-providers";
import { getAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { getOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { getSessionContext } from "@/src/modules/auth/data/get-session-context";

import "./globals.css";

// Variable fonts — omit `weight` (arrays break Turbopack: "exactly one entry").
// Inter is the UI typeface (owner decision Q10) for body and headings.
const inter = Inter({
  variable: "--font-sans",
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
};

export async function generateMetadata(): Promise<Metadata> {
  const { chrome } = await getSessionContext();
  const titleBase = chrome.organizationName || chrome.displayName;

  return {
    title: {
      default: titleBase,
      template: `%s · ${titleBase}`,
    },
    description: appConfig.description,
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const [{ user, capabilities, chrome }, orgTheme, areaColours] = await Promise.all([
    getSessionContext(),
    getOrgTheme(),
    getAreaColours(),
  ]);

  // Light only. The organisation palette is rendered on the server as
  // `data-theme`, so the first paint already has the right colours.
  return (
    <html
      lang="en"
      data-theme={orgTheme.palette}
      data-area-colours={areaColours.enabled ? "on" : "off"}
      className={cn(
        inter.variable,
        manrope.variable,
        geistMono.variable,
        plusJakarta.variable,
        "h-full antialiased",
      )}
    >
      <body className="min-h-full flex flex-col font-sans">
        <OrgBranding theme={orgTheme} areaColours={areaColours} />
        <AppProviders
          user={user}
          chrome={chrome}
          theme={orgTheme}
          capabilities={
            capabilities
              ? {
                  permissions: capabilities.permissions,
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
