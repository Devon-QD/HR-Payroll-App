"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandPalette } from "@/src/components/command-palette";
import { BreadcrumbLabelRegistryProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageTransition } from "@/src/components/layout/page-transition";
import { AppLauncher } from "@/src/components/shell/app-launcher";
import { AppRail } from "@/src/components/shell/app-rail";
import { ContextFlyout, ContextPanel } from "@/src/components/shell/context-panel";
import { MobileNav } from "@/src/components/shell/mobile-nav";
import { ShellHeader } from "@/src/components/shell/shell-header";
import { ShellProvider, useShell } from "@/src/components/shell/shell-context";
import "@/src/components/shell/shell.css";
import type { ShellServerNav } from "@/src/config/app-modules";
import { resolvePageArea } from "@/src/config/page-accents";
import { UI_SURFACE } from "@/src/config/ui-typography";
import type { NavMode } from "@/src/lib/shell/shell-preferences";
import { SettingsRail } from "@/src/components/settings/settings-rail";
import { isSettingsRoute } from "@/src/config/settings-nav.config";
import { AnnouncementBanner } from "@/src/modules/communication/announcements/components/announcement-banner";

/**
 * Area colours: the page region carries `data-area` from the route (rendered
 * on the server, so the first paint is right). Dialogs and menus portal to
 * <body>, so the area is mirrored there for them. The frame (header, rail,
 * panel) keeps the organisation theme.
 */
function usePortalArea(area: string | null) {
  useEffect(() => {
    const body = document.body;
    if (area) {
      body.dataset.portalArea = area;
    } else {
      delete body.dataset.portalArea;
    }
    return () => {
      delete body.dataset.portalArea;
    };
  }, [area]);
}

function Workspace({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const showSettings = isSettingsRoute(pathname);

  return (
    <div className={cn("flex min-w-0 flex-1 flex-col", showSettings && "lg:flex-row")}>
      {showSettings ? (
        <Suspense fallback={null}>
          <SettingsRail />
        </Suspense>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <PageTransition>{children}</PageTransition>
      </div>
    </div>
  );
}

function ShellFrame({ children }: { children: ReactNode }) {
  const area = resolvePageArea(usePathname() ?? "/");
  usePortalArea(area);
  const { mode, active, panelDocked } = useShell();

  return (
    // data-slot="sidebar-wrapper": keeps the frame out of the portal area
    // colours (globals.css) exactly as the old sidebar wrapper was.
    <div
      className="ec-shell"
      data-slot="sidebar-wrapper"
      data-mode={mode}
      data-panel={panelDocked ? "docked" : "hidden"}
      data-app={active?.id}
      // The page's colour area (hr, payroll, assets), as the old sidebar
      // provider exposed it; tests watch it stay put across record tabs.
      data-nav-area={area ?? undefined}
    >
      <a
        href="#main-content"
        className="sr-only z-[90] rounded-md bg-card px-3 py-2 text-sm font-medium text-heading shadow-overlay focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to main content
      </a>
      <ShellHeader />
      <AppRail />
      <div
        id="ec-context-dock"
        className="ec-panel-dock"
        data-testid="context-dock"
        aria-hidden={panelDocked ? undefined : true}
        inert={panelDocked ? undefined : true}
      >
        {active ? <ContextPanel app={active} variant="dock" /> : null}
      </div>
      <main
        data-slot="sidebar-inset"
        id="main-content"
        tabIndex={-1}
        className={cn("ec-workspace relative flex w-full min-w-0 flex-col", UI_SURFACE.contentCanvas)}
      >
        <AnnouncementBanner />
        <div data-slot="area-scope" data-area={area ?? undefined} className="flex min-w-0 flex-1 flex-col overflow-x-clip">
          <Workspace>{children}</Workspace>
        </div>
      </main>
      <ContextFlyout />
      <AppLauncher />
      <MobileNav />
      <CommandPalette />
    </div>
  );
}

export function AppShell({
  children,
  initialNavMode,
  serverNav,
}: {
  children: ReactNode;
  initialNavMode: NavMode;
  serverNav: ShellServerNav;
}) {
  return (
    <TooltipProvider>
      <ShellProvider initialMode={initialNavMode} serverNav={serverNav}>
        <BreadcrumbLabelRegistryProvider>
          <ShellFrame>{children}</ShellFrame>
        </BreadcrumbLabelRegistryProvider>
      </ShellProvider>
    </TooltipProvider>
  );
}
