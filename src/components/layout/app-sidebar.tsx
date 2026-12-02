"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftIcon } from "lucide-react";

import {
  filterNavigationForCapabilities,
  matchNavItemPrefix,
} from "@/src/config/navigation.config";
import {
  appConfig,
  buildDescription,
  buildLabel,
} from "@/src/config/app.config";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { cn } from "@/lib/utils";
import { SidebarUserCard } from "@/src/components/layout/sidebar-user-card";
import { useInboxBadge } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { useMessagesBadge } from "@/src/modules/communication/messages/hooks/use-messages-badge";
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

const COPYRIGHT_YEAR = new Date().getFullYear();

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
        "hover:bg-sidebar-accent/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
        "transition-colors duration-150",
      )}
    >
      <PanelLeftIcon className="size-3.5" aria-hidden />
    </button>
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  const { canAny, user } = useAuth();
  const chrome = useApplicationChrome();
  const sections = filterNavigationForCapabilities(canAny, {
    isBoard: user?.employee?.workforceCategory === "BOARD",
  });
  const inboxUnread = useInboxBadge();
  const messagesBadge = useMessagesBadge();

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
                <span className="nx-sidebar-mark" aria-hidden>
                  {brandInitials(brandName)}
                </span>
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
                  {section.items.filter((item) => item.feature !== "messages" || messagesBadge.enabled).map((item) => {
                    const isActive =
                      item.href === "/"
                        ? pathname === "/"
                        : matchNavItemPrefix(item, pathname) !== null;
                    const Icon = item.icon;

                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton
                          render={<Link href={item.href} />}
                          isActive={isActive}
                          tooltip={item.title}
                        >
                          <Icon />
                          <span>{item.title}</span>
                        </SidebarMenuButton>
                        {item.badge === "inbox" && inboxUnread > 0 ? (
                          <SidebarMenuBadge
                            data-testid="inbox-unread-badge"
                            aria-label={`${inboxUnread} unread`}
                            className="rounded-full bg-primary px-1.5 text-primary-foreground peer-hover/menu-button:text-primary-foreground peer-data-active/menu-button:text-primary-foreground"
                          >
                            {inboxUnread > 99 ? "99+" : inboxUnread}
                          </SidebarMenuBadge>
                        ) : null}
                        {item.badge === "messages" && messagesBadge.unread > 0 ? (
                          <SidebarMenuBadge
                            data-testid="messages-unread-badge"
                            aria-label={`${messagesBadge.unread} unread messages`}
                            className="rounded-full bg-primary px-1.5 text-primary-foreground peer-hover/menu-button:text-primary-foreground peer-data-active/menu-button:text-primary-foreground"
                          >
                            {messagesBadge.unread > 99 ? "99+" : messagesBadge.unread}
                          </SidebarMenuBadge>
                        ) : null}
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
        <p
          className="nx-sidebar-footer px-2.5 text-left text-[11px] leading-4 text-muted-foreground/80 tabular-nums group-data-[collapsible=icon]:hidden"
          title={`© ${COPYRIGHT_YEAR} ${appConfig.copyrightHolder}`}
        >
          © {COPYRIGHT_YEAR} {appConfig.copyrightHolder}
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
