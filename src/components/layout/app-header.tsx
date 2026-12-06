"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookMarked,
  CalendarPlus,
  PackagePlus,
  Plus,
  Receipt,
  Scale,
  Search,
  UserPlus,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";
import { productBrand } from "@/src/config/brand";
import { EnvironmentBadge } from "@/src/components/brand/environment-badge";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useBreadcrumbLabelOverrides } from "@/src/components/layout/breadcrumb-label-overrides";
import { HeaderBreadcrumbs } from "@/src/components/layout/header-breadcrumbs";
import {
  resolveBreadcrumb,
  resolveHeaderCrumbs,
  withCrumbAccess,
} from "@/src/components/layout/resolve-breadcrumb";
import { openCommandPalette } from "@/src/components/command-palette";
import { useListReturnContext } from "@/src/components/app/collection/list-context";
import { RecordPager } from "@/src/components/app/collection/record-pager";
import { applyListReturnToCrumbs } from "@/src/lib/collection-url";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { NotificationBell } from "@/src/modules/notifications";

export function AppHeader() {
  const pathname = usePathname();
  const labelOverrides = useBreadcrumbLabelOverrides();
  const { user, can, canAny } = useAuth();
  const listReturn = useListReturnContext();
  const chrome = useApplicationChrome();
  const crumbs = applyListReturnToCrumbs(
    withCrumbAccess(
      resolveHeaderCrumbs(resolveBreadcrumb(pathname, { labelOverrides })),
      canAny,
    ),
    listReturn?.from,
  );
  const showBreadcrumbs = crumbs.length > 0;

  // Quick-create shortcuts, each shown only to people allowed to use it.
  const createActions = [
    can("people.manage")
      ? { href: "/people/employees/new", label: "Add person", icon: UserPlus }
      : null,
    user?.employeeId
      ? { href: "/me/leave/new", label: "Request my leave", icon: CalendarPlus }
      : null,
    can("leave.manage")
      ? { href: "/people/leave/new", label: "Leave for an employee", icon: CalendarPlus }
      : null,
    user?.employeeId && user.employee?.workforceCategory !== "BOARD"
      ? { href: "/me/expenses?new=claim", label: "New expense claim", icon: Receipt }
      : null,
    user?.employeeId && user.employee?.workforceCategory !== "BOARD"
      ? { href: "/messages/r/new?desk=HR&category=CONFIDENTIAL_GRIEVANCE", label: "Raise a grievance", icon: Scale }
      : null,
    can("payroll.manage")
      ? { href: "/payroll/runs/new", label: "New pay period", icon: Wallet }
      : null,
    can("assets.manage")
      ? { href: "/assets/new", label: "New asset", icon: PackagePlus }
      : null,
    chrome.registry.enabled && can("registry.generate")
      ? { href: "/registry/new", label: "Generate reference", icon: BookMarked }
      : null,
  ].filter((action) => action !== null);
  return (
    <header
      className={`sticky top-0 z-20 flex h-14 min-w-0 shrink-0 items-center gap-3 px-3 sm:px-4 lg:gap-4 lg:px-6 ${UI_SURFACE.appHeader}`}
    >
      {/* Mobile sheet open only — desktop collapse lives in the sidebar. */}
      <SidebarTrigger
        className="text-foreground -ml-1 size-10 rounded-lg border border-border bg-card opacity-100 shadow-none hover:bg-canvas md:hidden [&_svg]:size-5"
      />
      {/* Phones: the sidebar (and its brand) is off-screen, so the top bar
          carries the EdgeConnect mark. */}
      <Link
        href="/"
        className="-mx-1 flex shrink-0 items-center rounded-md p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:hidden"
        aria-label={`${productBrand.name} home`}
        data-testid="header-product-brand"
      >
        <EdgeConnectLockup size="sm" markOnly />
      </Link>
      <EnvironmentBadge label={chrome.environmentLabel} className="md:hidden" />

      {/* Left: where you are. Shares leftover space with the actions so the
          search stays centred. */}
      <div className="flex min-w-0 flex-1 basis-0 items-center gap-2">
        {showBreadcrumbs ? <HeaderBreadcrumbs crumbs={crumbs} /> : null}
        <div data-slot="header-record-pager" className="contents">
          <RecordPager context={listReturn} />
        </div>
      </div>

      {/* Centre: search, 280px at lg; grows to 480px and centres from xl. */}
      <Button
        type="button"
        variant="outline"
        className="hidden h-9 min-w-[17.5rem] max-w-[30rem] flex-[0_1_17.5rem] justify-start xl:flex-[1_1_30rem] gap-2 border-border border-b-[var(--input-strong)] bg-card px-3 text-sm font-normal text-muted-foreground shadow-none hover:border-border-strong hover:border-b-[var(--input-strong)] hover:bg-card lg:inline-flex"
        onClick={openCommandPalette}
        aria-label="Search people, records and actions (Ctrl+K)"
        aria-keyshortcuts="Control+K"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Search people, records…</span>
        <kbd className="ml-auto shrink-0 rounded-[5px] border border-border-strong bg-card px-1.5 py-px font-sans text-[11px] leading-4 font-medium text-muted-foreground">
          Ctrl K
        </kbd>
      </Button>

      {/* Right: actions. */}
      <div className="flex shrink-0 items-center justify-end gap-2 lg:gap-3 xl:flex-1 xl:basis-0">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-10 lg:hidden"
          onClick={openCommandPalette}
          aria-label="Search"
        >
          <Search className="size-5" aria-hidden />
        </Button>
        {createActions.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  className="h-9 gap-1.5"
                  aria-label="Create new"
                />
              }
            >
              <Plus className="size-4" aria-hidden />
              <span className="hidden sm:inline">New</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {createActions.map((action) => {
                const Icon = action.icon;
                return (
                  <DropdownMenuItem
                    key={action.href}
                    render={<Link href={action.href} />}
                  >
                    <Icon className="size-4" aria-hidden />
                    {action.label}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <NotificationBell />
      </div>
    </header>
  );
}
