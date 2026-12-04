"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftIcon } from "lucide-react";

import {
  filterNavigationForCapabilities,
  matchNavItemPrefix,
} from "@/src/config/navigation.config";
import { resolvePageArea } from "@/src/config/page-accents";
import {
  appConfig,
  buildDescription,
  buildLabel,
} from "@/src/config/app.config";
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

/** Up to two letters for the brand mark, e.g. "TURHC" → "TU", "Acme Ltd" → "AL". */
function brandInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0] ?? "?").slice(0, 2).toUpperCase();
}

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

  /** Prefer live org name; fall back to product name. */
  const brandName =
    chrome.organizationName?.trim() ||
    chrome.displayName?.trim() ||
    appConfig.displayName;

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex items-start gap-1 px-1 py-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:items-center">
              <SidebarMenuButton
                size="lg"
                render={<Link href="/" />}
                className="min-w-0 flex-1 gap-2.5 hover:bg-transparent data-[slot=sidebar-menu-button]:h-auto data-[slot=sidebar-menu-button]:items-center data-[slot=sidebar-menu-button]:py-2"
                tooltip={brandName}
              >
                {chrome.logoVersion ? (
                  // eslint-disable-next-line @next/next/no-img-element -- small versioned logo from settings
                  <img
                    src={`/brand-logo?v=${chrome.logoVersion}`}
                    alt=""
                    aria-hidden
                    className="nx-sidebar-mark bg-white object-contain p-0.5"
                    data-testid="org-logo"
                  />
                ) : (
                  <span className="nx-sidebar-mark" aria-hidden>
                    {brandInitials(brandName)}
                  </span>
                )}
                <div className="flex min-w-0 flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
                  <span className="truncate font-heading text-base font-bold tracking-tight">
                    {brandName}
                  </span>
                  <span className="nx-sidebar-version" title={buildDescription()}>
                    {buildLabel()}
                  </span>
                </div>
              </SidebarMenuButton>
              <div className="pt-1.5 group-data-[collapsible=icon]:pt-0">
                <SidebarCollapseControl />
              </div>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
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
                  {section.items.filter((item) => item.feature !== "messages" || counts.messages !== null).map((item) => {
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
                          tooltip={item.title}
                        >
                          <Icon />
                          <span>{item.title}</span>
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
          className="nx-sidebar-footer mt-2 space-y-1 border-t border-sidebar-border/60 px-2.5 pt-3 pb-1 text-center text-[11px] leading-4 text-muted-foreground/80 group-data-[collapsible=icon]:hidden"
          data-testid="sidebar-footer"
        >
          <p>
            Designed &amp; developed by{" "}
            <a
              href={appConfig.copyrightUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium whitespace-nowrap text-foreground/80 underline-offset-2 transition-colors hover:text-foreground hover:underline"
            >
              {appConfig.copyrightHolder}
            </a>
          </p>
          <p>© {new Date().getFullYear()} All rights reserved.</p>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
