"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CommandPalette } from "@/src/components/command-palette";
import { AppHeader } from "@/src/components/layout/app-header";
import { AppSidebar } from "@/src/components/layout/app-sidebar";
import { BreadcrumbLabelRegistryProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageTransition } from "@/src/components/layout/page-transition";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { AnnouncementBanner } from "@/src/modules/communication/announcements/components/announcement-banner";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <BreadcrumbLabelRegistryProvider>
          <AppSidebar />
          <SidebarInset>
            <AppHeader />
            <AnnouncementBanner />
            <div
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
