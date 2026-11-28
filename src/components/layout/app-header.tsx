"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "@wrksz/themes/client";
import { KeyRound, LogOut, Moon, Sun } from "lucide-react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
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
import {
  resolveBreadcrumb,
  shouldShowAppBreadcrumbs,
  simplifyAppBreadcrumbs,
} from "@/src/components/layout/resolve-breadcrumb";
import { resolveProfileBadgeRole } from "@/src/config/profile-badge";
import { UI_SURFACE } from "@/src/config/ui-typography";
import { ChangePasswordDialog } from "@/src/modules/auth/components/change-password-dialog";
import { logout } from "@/src/modules/auth/actions/login";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { NotificationBell } from "@/src/modules/notifications";

function initials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

export function AppHeader() {
  const pathname = usePathname();
  const labelOverrides = useBreadcrumbLabelOverrides();
  const allCrumbs = resolveBreadcrumb(pathname, { labelOverrides });
  const showBreadcrumbs = shouldShowAppBreadcrumbs(allCrumbs);
  const crumbs = showBreadcrumbs ? simplifyAppBreadcrumbs(allCrumbs) : [];
  const { user, capabilities } = useAuth();
  const { theme, setTheme } = useTheme();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const displayName = user
    ? `${user.firstName} ${user.lastName}`
    : "Signed out";
  const email = user?.email ?? "";
  const isDark = theme === "dark";
  const profileRole = resolveProfileBadgeRole(capabilities?.roleCodes);

  return (
    <header
      className={`sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 px-4 ${UI_SURFACE.appHeader}`}
    >
      {/* Mobile sheet open only — desktop collapse lives in the sidebar. */}
      <SidebarTrigger
        className="text-muted-foreground hover:text-foreground -ml-1 size-7 rounded-none border border-transparent bg-transparent opacity-70 shadow-none hover:bg-muted/50 hover:opacity-100 md:hidden"
      />

      {showBreadcrumbs ? (
        <Breadcrumb className="hidden min-w-0 sm:block">
          <BreadcrumbList>
            {crumbs.map((crumb, index) => (
              <div key={`${crumb.href}-${index}`} className="contents">
                {index > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem>
                  {crumb.current ? (
                    <BreadcrumbPage className="truncate text-[0.9375rem] font-semibold">
                      {crumb.label}
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink
                      className="text-[0.9375rem] font-medium"
                      render={<Link href={crumb.href} />}
                    >
                      {crumb.label}
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </div>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      ) : null}

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <NotificationBell />

        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="nx-profile-badge"
                data-role={profileRole}
                aria-label="Account menu"
                data-testid="profile-badge"
              />
            }
          >
            <Avatar size="sm" className="rounded-none after:hidden">
              <AvatarFallback className="rounded-none bg-transparent text-inherit">
                {user ? initials(user.firstName, user.lastName) : "?"}
              </AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-none">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[0.9375rem] font-semibold">
                    {displayName}
                  </span>
                  {email && (
                    <span className="text-sm text-muted-foreground">
                      {email}
                    </span>
                  )}
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => setTheme(isDark ? "light" : "dark")}
            >
              {isDark ? (
                <Sun className="size-4" aria-hidden />
              ) : (
                <Moon className="size-4" aria-hidden />
              )}
              Theme
              <span className="text-muted-foreground ml-auto text-xs">
                {isDark ? "Dark" : "Light"}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setMenuOpen(false);
                setChangePasswordOpen(true);
              }}
            >
              <KeyRound className="size-4" aria-hidden />
              Change password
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
