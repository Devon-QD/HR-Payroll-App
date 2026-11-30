"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "@wrksz/themes/client";
import { KeyRound, LogOut, MonitorSmartphone, Moon, Sun } from "lucide-react";
import { toast } from "sonner";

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
import { signOutOtherSessions } from "@/src/modules/auth/actions/manage-own-sessions";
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
      className={`sticky top-0 z-20 flex h-14 min-w-0 shrink-0 items-center gap-2 px-3 sm:gap-3 sm:px-4 ${UI_SURFACE.appHeader}`}
    >
      {/* Mobile sheet open only — desktop collapse lives in the sidebar. */}
      <SidebarTrigger
        className="text-foreground -ml-1 size-10 rounded-none border border-border bg-muted/60 opacity-100 shadow-none hover:bg-muted md:hidden [&_svg]:size-5"
      />

      {showBreadcrumbs ? (
        <Breadcrumb className="min-w-0 flex-1 overflow-hidden">
          <BreadcrumbList className="flex-nowrap">
            {crumbs.map((crumb, index) => {
              const earlier = index < crumbs.length - 1;
              return (
                <div
                  key={`${crumb.href}-${index}`}
                  className={earlier ? "hidden sm:contents" : "contents"}
                >
                  {index > 0 && (
                    <BreadcrumbSeparator className="hidden sm:block" />
                  )}
                  <BreadcrumbItem className="min-w-0">
                    {crumb.current ? (
                      <BreadcrumbPage className="truncate text-[0.9375rem] font-semibold">
                        {crumb.label}
                      </BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink
                        className="truncate text-[0.9375rem] font-medium"
                        render={<Link href={crumb.href} />}
                      >
                        {crumb.label}
                      </BreadcrumbLink>
                    )}
                  </BreadcrumbItem>
                </div>
              );
            })}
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
                className="nx-profile-badge size-10 xl:size-8"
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
          <DropdownMenuContent align="end" className="w-56 max-w-[calc(100vw-1rem)] rounded-none">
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
