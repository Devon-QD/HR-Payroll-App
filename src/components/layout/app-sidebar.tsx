"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftIcon } from "lucide-react";

import {
  filterNavigationForCapabilities,
  matchNavItemPrefix,
} from "@/src/config/navigation.config";
import { resolvePageArea } from "@/src/config/page-accents";
import { productBrand } from "@/src/config/brand";
import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { ProductSignature } from "@/src/components/brand/product-signature";
import { EnvironmentBadge } from "@/src/components/brand/environment-badge";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { cn } from "@/lib/utils";
import { SidebarUserCard } from "@/src/components/layout/sidebar-user-card";
import { badgeText, type NavCounts } from "@/src/modules/communication/nav-counts/nav-count-rules";
import { useNavCounts } from "@/src/modules/communication/nav-counts/use-nav-counts";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";

import "./nx-sidebar.css";

function SidebarCollapseControl() {
  const { toggleSidebar, state } = useSidebar();
  const collapsed = state === "collapsed";

  return (
    <button
      type="button"
      data-slot="sidebar-collapse"
      onClick={toggleSidebar}
      title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      className={cn(
        "nx-sidebar-collapse hidden size-9 shrink-0 items-center justify-center rounded-lg border border-transparent md:inline-flex",
        "text-sidebar-foreground/45 hover:text-sidebar-foreground/80",
        "hover:bg-sidebar-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
        "transition-colors duration-150",
      )}
    >
      <PanelLeftIcon className="size-3.5" aria-hidden />
    </button>
  );
}

const BADGE_LABEL: Record<keyof NavCounts, (n: number) => string> = {
  inbox: (n) => `${n} unread`,
  messages: (n) => `${n} unread messages`,
  helpRequests: (n) => `${n} requests with new replies`,
  helpDesk: (n) => `${n} desk requests to look at`,
  announcements: (n) => `${n} announcements to acknowledge or policies to sign`,
  signOff: (n) => `${n} waiting for your signature`,
};

const BADGE_TEST_ID: Record<keyof NavCounts, string> = {
  inbox: "inbox-unread-badge",
  messages: "messages-unread-badge",
  helpRequests: "help-requests-badge",
  helpDesk: "help-desk-badge",
  announcements: "announcements-badge",
  signOff: "sign-off-badge",
};

function NavCountBadge({ kind, counts }: { kind: keyof NavCounts; counts: NavCounts }) {
  const count = counts[kind];
  if (!count) return null;
  return (
    <SidebarMenuBadge
      data-testid={BADGE_TEST_ID[kind]}
      aria-label={BADGE_LABEL[kind](count)}
      className="rounded-full bg-primary px-1.5 text-primary-foreground tabular-nums peer-hover/menu-button:text-primary-foreground peer-data-active/menu-button:text-primary-foreground"
    >
      {badgeText(count)}
    </SidebarMenuBadge>
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  const { canAny, user } = useAuth();
  const chrome = useApplicationChrome();
  const sections = filterNavigationForCapabilities(canAny, {
    isBoard: user?.employee?.workforceCategory === "BOARD",
  });
  const counts = useNavCounts();

  /** "Staging" on a test server, null in production. */
  const environment = chrome.environmentLabel;

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="nx-sidebar-brand">
        {/* EdgeConnect is the only brand on app screens (owner, 4 Dec
            2026): no organisation logo or name here. The organisation's
            name appears on downloaded and printed documents and emails. */}
        <div className="flex items-start justify-between gap-1 px-2 pt-2 pb-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-2 group-data-[collapsible=icon]:px-0">
          {/* The brand, with the STAGING badge on its own line underneath so
              the larger wordmark is never covered (production has no badge). */}
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-2">
            <Link
              href="/"
              className="nx-sidebar-product flex min-w-0 max-w-full items-center rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] group-data-[collapsible=icon]:px-0"
              aria-label={`${productBrand.name} home${environment ? ` (${environment})` : ""}`}
              title={environment ? `${productBrand.name} · ${environment}` : productBrand.name}
              data-testid="sidebar-product-brand"
            >
              <EdgeConnectLockup size="md" className="min-w-0 group-data-[collapsible=icon]:hidden" />
              <EdgeConnectLockup size="md" markOnly className="hidden group-data-[collapsible=icon]:inline-flex animate-in fade-in-0 duration-300 motion-reduce:animate-none" />
            </Link>
            <EnvironmentBadge
              label={environment}
              className="ml-1.5 group-data-[collapsible=icon]:ml-0 group-data-[collapsible=icon]:px-1 group-data-[collapsible=icon]:text-[8px]"
            />
          </div>
          <SidebarCollapseControl />
        </div>
      </SidebarHeader>

      <SidebarContent>
        {sections.map((section, index) => (
          <div key={section.id}>
            {index > 0 && <SidebarSeparator className="mx-0" />}
            <SidebarGroup>
              {section.showLabel && (
                <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
              )}
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items
                    .filter((item) => item.feature !== "messages" || counts.messages !== null)
                    .filter((item) => item.feature !== "registry" || chrome.registry.enabled)
                    .map((item) => {
                    const isActive =
                      item.href === "/"
                        ? pathname === "/"
                        : matchNavItemPrefix(item, pathname) !== null;
                    const Icon = item.icon;

                    return (
                      <SidebarMenuItem
                        key={item.href}
                        data-area={resolvePageArea(item.href) ?? undefined}
                      >
                        <SidebarMenuButton
                          render={<Link href={item.href} />}
                          isActive={isActive}
                          tooltip={item.feature === "registry" ? chrome.registry.label : item.title}
                        >
                          <Icon />
                          <span>{item.feature === "registry" ? chrome.registry.label : item.title}</span>
                        </SidebarMenuButton>
                        {item.badge ? <NavCountBadge kind={item.badge} counts={counts} /> : null}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </div>
        ))}
      </SidebarContent>

      <SidebarFooter className="nx-sidebar-foot gap-2.5 p-2.5 pb-3">
        <SidebarUserCard />
        <div
          className="nx-sidebar-footer mt-2 border-t border-sidebar-border/60 px-2.5 pt-3 pb-1 group-data-[collapsible=icon]:hidden"
          data-testid="sidebar-footer"
        >
          <ProductSignature />
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
