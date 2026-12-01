"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronsUpDown,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import "@/components/ui/nx-profile-badge.css";
import {
  PROFILE_BADGE_DEFAULT_ROLE,
  resolveProfileBadgeRole,
} from "@/src/config/profile-badge";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import { ChangePasswordDialog } from "@/src/modules/auth/components/change-password-dialog";
import { logout } from "@/src/modules/auth/actions/login";
import { signOutOtherSessions } from "@/src/modules/auth/actions/manage-own-sessions";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { profilePhotoUrl } from "@/src/modules/hr/lib/profile-photo-shared";

function initials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

/** "HR_PAYROLL_ADMINISTRATOR" → "HR payroll administrator". */
function roleLabel(code: string): string {
  const words = code.toLowerCase().split("_");
  return words
    .map((word, index) =>
      word === "hr"
        ? "HR"
        : index === 0
          ? word.charAt(0).toUpperCase() + word.slice(1)
          : word,
    )
    .join(" ");
}

/**
 * Signed-in user card at the foot of the sidebar: avatar, name and role, with
 * the account menu opening upward. Collapsed sidebar shows the avatar only;
 * on phones it sits at the bottom of the navigation drawer.
 */
export function SidebarUserCard() {
  const { user, capabilities } = useAuth();
  const chrome = useApplicationChrome();
  const { isMobile, state, setOpenMobile } = useSidebar();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  const displayName = user ? `${user.firstName} ${user.lastName}` : "Signed out";
  const email = user?.email ?? "";
  const role = resolveProfileBadgeRole(capabilities?.roleCodes);
  const photoVersion = user?.employee?.profilePhoto?.storedFileId;
  const photoSrc =
    user?.employeeId && photoVersion
      ? profilePhotoUrl(user.employeeId, photoVersion)
      : null;
  const organisation =
    chrome.organizationName?.trim() || chrome.displayName?.trim() || "";
  const subtitle =
    role === PROFILE_BADGE_DEFAULT_ROLE ? organisation : roleLabel(role);

  const closeMenus = () => {
    setMenuOpen(false);
    if (isMobile) setOpenMobile(false);
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="nx-user-card"
                tooltip={displayName}
                aria-label={`Account menu for ${displayName}`}
                data-testid="profile-badge"
              />
            }
          >
            <span
              className="nx-profile-badge nx-user-card-avatar"
              data-role={role}
              aria-hidden
            >
              {photoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
                <img
                  src={photoSrc}
                  alt=""
                  width={36}
                  height={36}
                  className="size-full rounded-full object-cover"
                />
              ) : user ? (
                initials(user.firstName, user.lastName)
              ) : (
                "?"
              )}
            </span>
            <span className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate text-sm font-semibold text-heading">
                {displayName}
              </span>
              <span
                className="truncate text-xs text-muted-foreground"
                title={organisation || undefined}
              >
                {subtitle}
              </span>
            </span>
            <ChevronsUpDown
              className="ml-auto size-4 text-muted-foreground"
              aria-hidden
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? "top" : state === "collapsed" ? "right" : "top"}
            align={isMobile ? "start" : "end"}
            sideOffset={8}
            className="w-60 max-w-[calc(100vw-1rem)]"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[0.9375rem] font-semibold text-heading">
                    {displayName}
                  </span>
                  {email ? (
                    <span className="text-sm break-all text-muted-foreground">
                      {email}
                    </span>
                  ) : null}
                  {organisation ? (
                    <span className="text-xs text-muted-foreground">
                      {organisation}
                    </span>
                  ) : null}
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {user?.employeeId ? (
              <DropdownMenuItem
                render={<Link href="/me" />}
                onClick={closeMenus}
              >
                <UserRound className="size-4" aria-hidden />
                My profile
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              render={<Link href="/account/security" />}
              onClick={closeMenus}
            >
              <ShieldCheck className="size-4" aria-hidden />
              Security &amp; MFA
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
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
