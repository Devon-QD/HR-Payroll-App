"use client";

import Link from "next/link";
import { HoverPrefetchLink } from "@/src/components/shell/hover-prefetch-link";
import { usePathname } from "next/navigation";
import {
  BookMarked,
  CalendarPlus,
  LifeBuoy,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  PackagePlus,
  PanelLeft,
  Plus,
  Receipt,
  Scale,
  Search,
  UserPlus,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { EnvironmentBadge } from "@/src/components/brand/environment-badge";
import { openCommandPalette } from "@/src/components/command-palette";
import { useListReturnContext } from "@/src/components/app/collection/list-context";
import { RecordPager } from "@/src/components/app/collection/record-pager";
import { useBreadcrumbLabelOverrides } from "@/src/components/layout/breadcrumb-label-overrides";
import { HeaderBreadcrumbs } from "@/src/components/layout/header-breadcrumbs";
import { resolveBreadcrumb, resolveHeaderCrumbs, withCrumbAccess } from "@/src/components/layout/resolve-breadcrumb";
import { AccountMenu } from "@/src/components/shell/account-menu";
import { IdleSignOut } from "@/src/components/shell/idle-sign-out";
import { useShell } from "@/src/components/shell/shell-context";
import { productBrand } from "@/src/config/brand";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import { applyListReturnToCrumbs } from "@/src/lib/collection-url";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { badgeText } from "@/src/modules/communication/nav-counts/nav-count-rules";
import { NotificationBell } from "@/src/modules/notifications";

/**
 * Global header: navigation toggle (above the rail), the EdgeConnect
 * lockup, where you are, search (Ctrl+K), create, messages, notifications,
 * focus and the account menu. Every control here appears once in the app.
 */
export function ShellHeader() {
  const pathname = usePathname();
  const labelOverrides = useBreadcrumbLabelOverrides();
  const { user, can, canAny } = useAuth();
  const listReturn = useListReturnContext();
  const chrome = useApplicationChrome();
  const { mode, setMode, isPhone, panelDocked, flyout, drawerOpen, canDock, counts, toggleNavigation } = useShell();

  const crumbs = applyListReturnToCrumbs(
    withCrumbAccess(resolveHeaderCrumbs(resolveBreadcrumb(pathname, { labelOverrides })), canAny),
    listReturn?.from,
  );

  const isBoard = user?.employee?.workforceCategory === "BOARD";
  // Quick-create shortcuts, each shown only to people allowed to use it.
  const createActions = [
    can("people.manage") ? { href: "/people/employees/new", label: "Add person", icon: UserPlus } : null,
    user?.employeeId ? { href: "/me/leave/new", label: "Request my leave", icon: CalendarPlus } : null,
    can("leave.manage") ? { href: "/people/leave/new", label: "Leave for an employee", icon: CalendarPlus } : null,
    user?.employeeId && !isBoard ? { href: "/me/expenses?new=claim", label: "New expense claim", icon: Receipt } : null,
    user?.employeeId ? { href: "/messages/r/new", label: "Ask for help", icon: LifeBuoy } : null,
    user?.employeeId && !isBoard
      ? { href: "/messages/r/new?desk=HR&category=CONFIDENTIAL_GRIEVANCE", label: "Raise a grievance", icon: Scale }
      : null,
    can("payroll.manage") ? { href: "/payroll/runs/new", label: "New pay period", icon: Wallet } : null,
    canAny("assets.manage", "assets.scoped_register") ? { href: "/assets/new", label: "New asset", icon: PackagePlus } : null,
    chrome.registry.enabled && can("registry.generate")
      ? { href: "/registry/new", label: "Generate reference", icon: BookMarked }
      : null,
  ].filter((action) => action !== null);

  const navOpen = isPhone ? drawerOpen : mode === "focus" ? false : canDock ? panelDocked : flyout !== null;
  const toggleLabel = isPhone
    ? "Open navigation"
    : mode === "focus"
      ? "Show navigation"
      : navOpen
        ? "Hide navigation panel"
        : "Show navigation panel";
  const messages = counts.messages;

  return (
    <header className="ec-header nx-app-header" data-slot="shell-header">
      <div className="ec-header-start">
        <div className="ec-header-toggle-cell">
          <button
            type="button"
            className="ec-icon-btn"
            onClick={toggleNavigation}
            aria-label={toggleLabel}
            title={`${toggleLabel} · Ctrl+\\`}
            aria-expanded={navOpen}
            aria-controls={isPhone ? "ec-nav-drawer" : canDock ? "ec-context-dock" : "ec-context-flyout"}
            data-flyout-trigger=""
            data-testid="nav-toggle"
          >
            {isPhone ? <Menu aria-hidden /> : <PanelLeft aria-hidden />}
          </button>
        </div>
        <HoverPrefetchLink
          href="/"
          className="flex min-w-0 items-center rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          aria-label={`${productBrand.name} home${chrome.environmentLabel ? ` (${chrome.environmentLabel})` : ""}`}
          data-testid="header-product-brand"
        >
          <EdgeConnectLockup size="sm" className="hidden sm:inline-flex" />
          <EdgeConnectLockup size="sm" markOnly className="sm:hidden" />
        </HoverPrefetchLink>
        <EnvironmentBadge label={chrome.environmentLabel} className="ml-1" />
      </div>

      {/* Where you are. Shares leftover space with the actions so search stays centred. */}
      <div className="hidden min-w-0 flex-1 basis-0 items-center gap-2 pl-2 md:flex">
        {crumbs.length > 0 ? <HeaderBreadcrumbs crumbs={crumbs} /> : null}
        <div data-slot="header-record-pager" className="contents">
          <RecordPager context={listReturn} />
        </div>
      </div>
      <div className="flex-1 md:hidden" />

      <Button
        type="button"
        variant="outline"
        className="hidden h-9 min-w-[15rem] max-w-[30rem] flex-[0_1_17.5rem] justify-start gap-2 border-border border-b-[var(--input-strong)] bg-card px-3 text-sm font-normal text-muted-foreground shadow-none hover:border-border-strong hover:border-b-[var(--input-strong)] hover:bg-card lg:inline-flex xl:flex-[1_1_30rem]"
        onClick={openCommandPalette}
        aria-label="Search people, records and actions (Ctrl+K)"
        aria-keyshortcuts="Control+K Meta+K"
        data-testid="header-search"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Search people, records, apps…</span>
        <kbd className="ml-auto shrink-0 rounded-[5px] border border-border-strong bg-card px-1.5 py-px font-sans text-[0.6875rem] leading-4 font-medium text-muted-foreground">
          Ctrl K
        </kbd>
      </Button>

      <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-1.5 xl:flex-1 xl:basis-0">
        <button type="button" className="ec-icon-btn" data-hide-from="lg" onClick={openCommandPalette} aria-label="Search">
          <Search aria-hidden />
        </button>
        {createActions.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" className="mr-1 h-9 gap-1.5" aria-label="Create new" />}>
              <Plus className="size-4" aria-hidden />
              <span className="hidden sm:inline">New</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {createActions.map((action) => {
                const Icon = action.icon;
                return (
                  <DropdownMenuItem key={action.href} render={<Link href={action.href} />}>
                    <Icon className="size-4" aria-hidden />
                    {action.label}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {messages !== null && !isBoard ? (
          <HoverPrefetchLink
            href="/messages"
            className="ec-icon-btn" data-show-from="sm"
            aria-label={messages > 0 ? `Messages, ${messages} unread` : "Messages"}
            title="Messages"
            data-testid="header-messages"
          >
            <MessageSquare aria-hidden />
            {messages > 0 ? (
              <span className="ec-count" aria-hidden>
                {badgeText(messages)}
              </span>
            ) : null}
          </HoverPrefetchLink>
        ) : null}
        <NotificationBell />
        {!isPhone ? (
          <button
            type="button"
            className="ec-icon-btn" data-show-from="md"
            aria-pressed={mode === "focus"}
            aria-label={mode === "focus" ? "Leave focus mode" : "Focus mode (hide navigation)"}
            title={mode === "focus" ? "Leave focus · Ctrl+Shift+\\" : "Focus · Ctrl+Shift+\\"}
            onClick={() => setMode(mode === "focus" ? (canDock ? "expanded" : "compact") : "focus")}
            data-testid="focus-toggle"
          >
            {mode === "focus" ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          </button>
        ) : null}
        <AccountMenu />
        <IdleSignOut />
      </div>
    </header>
  );
}
