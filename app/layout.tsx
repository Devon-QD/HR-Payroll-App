import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Geist_Mono, Manrope, Plus_Jakarta_Sans } from "next/font/google";
import { ThemeProvider, getTheme } from "@wrksz/themes/next";

import { cn } from "@/lib/utils";
import { OrgBranding } from "@/src/components/layout/org-branding";
import { appConfig } from "@/src/config/app.config";
import { AppProviders } from "@/src/core/providers/app-providers";
import { getSessionContext } from "@/src/modules/auth/data/get-session-context";

import "./globals.css";

// Variable fonts — omit `weight` (arrays break Turbopack: "exactly one entry").
const manrope = Manrope({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-heading",
  subsets: ["latin"],
  display: "swap",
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
  const [{ user, capabilities, chrome }, themePreference] = await Promise.all([
    getSessionContext(),
    getTheme({ defaultTheme: "system" }),
  ]);

  // Cookie-backed light/dark can be applied on the server to avoid FOUC.
  // "system" stays unresolved here; the blocking theme script handles it.
  const themeClass =
    themePreference === "light" || themePreference === "dark"
      ? themePreference
      : undefined;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        manrope.variable,
        geistMono.variable,
        plusJakarta.variable,
        "h-full antialiased",
        themeClass,
      )}
    >
      <body className="min-h-full flex flex-col font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          // Hybrid: cookie for SSR/zero-flash + localStorage fallback for
          // preferences set before cookie storage was enabled.
          storage="hybrid"
          storageKey="theme"
        >
          <OrgBranding accentHex={chrome.brandAccent} />
          <AppProviders
            user={user}
            chrome={chrome}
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
        </ThemeProvider>
      </body>
    </html>
  );
}
