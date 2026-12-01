"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarPlus,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  PackagePlus,
  Plus,
  Search,
  UserPlus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTrigger } from "@/components/ui/sidebar";
import "@/components/ui/nx-profile-badge.css";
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
import { resolveProfileBadgeRole } from "@/src/config/profile-badge";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { ChangePasswordDialog } from "@/src/modules/auth/components/change-password-dialog";
import { logout } from "@/src/modules/auth/actions/login";
import { signOutOtherSessions } from "@/src/modules/auth/actions/manage-own-sessions";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { NotificationBell } from "@/src/modules/notifications";

function initials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

export function AppHeader() {
  const pathname = usePathname();
  const labelOverrides = useBreadcrumbLabelOverrides();
  const { user, capabilities, can, canAny } = useAuth();
  const listReturn = useListReturnContext();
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
    can("payroll.manage")
      ? { href: "/payroll/runs/new", label: "New pay period", icon: Wallet }
      : null,
    can("assets.manage")
      ? { href: "/assets/new", label: "New asset", icon: PackagePlus }
      : null,
  ].filter((action) => action !== null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const displayName = user
    ? `${user.firstName} ${user.lastName}`
    : "Signed out";
  const email = user?.email ?? "";
  const profileRole = resolveProfileBadgeRole(capabilities?.roleCodes);

  return (
    <header
      className={`sticky top-0 z-20 flex h-14 min-w-0 shrink-0 items-center gap-2 px-3 sm:gap-3 sm:px-4 lg:px-6 ${UI_SURFACE.appHeader}`}
    >
      {/* Mobile sheet open only — desktop collapse lives in the sidebar. */}
      <SidebarTrigger
        className="text-foreground -ml-1 size-10 rounded-lg border border-border bg-card opacity-100 shadow-none hover:bg-canvas md:hidden [&_svg]:size-5"
      />

      {showBreadcrumbs ? <HeaderBreadcrumbs crumbs={crumbs} /> : null}
      <RecordPager context={listReturn} />

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="hidden h-9 w-80 justify-start gap-2 border-border bg-canvas text-sm font-normal text-muted-foreground shadow-none hover:bg-card lg:inline-flex"
          onClick={openCommandPalette}
          aria-label="Search (Ctrl+K)"
        >
          <Search className="size-4" aria-hidden />
          <span className="truncate">Search people, records…</span>
          <kbd className="ml-auto rounded-[5px] border border-border-strong bg-card px-1.5 font-sans text-[11px] font-medium">
            Ctrl K
          </kbd>
        </Button>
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
                  size="sm"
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

        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="nx-profile-badge ml-1 size-9"
                data-role={profileRole}
                aria-label="Account menu"
                data-testid="profile-badge"
              />
            }
          >
            <Avatar size="sm" className="rounded-full after:hidden">
              <AvatarFallback className="rounded-full bg-transparent text-inherit">
                {user ? initials(user.firstName, user.lastName) : "?"}
              </AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 max-w-[calc(100vw-1rem)]">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[0.9375rem] font-semibold">
                    {displayName}
                  </span>
                  {email && (
                    <span className="text-sm break-all text-muted-foreground">
                      {email}
                    </span>
                  )}
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                setMenuOpen(false);
                setChangePasswordOpen(true);
              }}
            >
              <KeyRound className="size-4" aria-hidden />
              Change password
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setMenuOpen(false);
                void signOutOtherSessions()
                  .then((result) => toast.success(result.message))
                  .catch(() =>
                    toast.error("Couldn't sign out other sessions. Try again."),
                  );
              }}
            >
              <MonitorSmartphone className="size-4" aria-hidden />
              Sign out other devices
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <form action={logout}>
              <DropdownMenuItem
                variant="destructive"
                nativeButton
                render={<button type="submit" className="w-full" />}
              >
                <LogOut className="size-4" aria-hidden />
                Log out
              </DropdownMenuItem>
            </form>
          </DropdownMenuContent>
        </DropdownMenu>

        <ChangePasswordDialog
          open={changePasswordOpen}
          onOpenChange={setChangePasswordOpen}
        />
      </div>
    </header>
  );
}
