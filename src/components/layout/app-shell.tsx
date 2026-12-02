"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandPalette } from "@/src/components/command-palette";
import { AppHeader } from "@/src/components/layout/app-header";
import { AppSidebar } from "@/src/components/layout/app-sidebar";
import { BreadcrumbLabelRegistryProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageTransition } from "@/src/components/layout/page-transition";
import { resolvePageArea } from "@/src/config/page-accents";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { AnnouncementBanner } from "@/src/modules/communication/announcements/components/announcement-banner";

/**
 * Area colours: the page region carries `data-area` from the route (rendered
 * on the server, so the first paint is right). Dialogs and menus portal to
 * <body>, so the area is mirrored there for them. The sidebar is tinted with
 * the area too (data-nav-area, see nx-sidebar.css); the header keeps the
 * organisation theme.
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

export function AppShell({ children }: { children: ReactNode }) {
  const area = resolvePageArea(usePathname() ?? "/");
  usePortalArea(area);

  return (
    <TooltipProvider>
      <SidebarProvider data-nav-area={area ?? undefined}>
        <BreadcrumbLabelRegistryProvider>
          <AppSidebar />
          <SidebarInset>
            <AppHeader />
            <AnnouncementBanner />
            <div
              data-slot="area-scope"
              data-area={area ?? undefined}
              className={cn(
                "flex min-w-0 flex-1 flex-col overflow-x-clip",
                UI_SURFACE.contentCanvas,
              )}
            >
              <PageTransition>{children}</PageTransition>
            </div>
          </SidebarInset>
          <CommandPalette />
        </BreadcrumbLabelRegistryProvider>
      </SidebarProvider>
    </TooltipProvider>
  );
}
