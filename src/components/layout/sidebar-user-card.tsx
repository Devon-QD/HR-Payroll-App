"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  BookOpen,
  ChevronsUpDown,
  KeyRound,
  LifeBuoy,
  LogOut,
  MonitorSmartphone,
  Settings,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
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
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import "@/components/ui/nx-profile-badge.css";
import { ColorSchemeMenuGroup } from "@/src/components/layout/color-scheme-menu";
import { DensityMenuGroup } from "@/src/components/layout/density-menu";
import { resolveProfileBadgeRole } from "@/src/config/profile-badge";
import { accountRoleCode, accountRoleLabel } from "@/src/components/layout/account-role";
import { SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";
import { ChangePasswordDialog } from "@/src/modules/auth/components/change-password-dialog";
import { logout } from "@/src/modules/auth/actions/login";
import { signOutOtherSessions } from "@/src/modules/auth/actions/manage-own-sessions";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { profilePhotoUrl } from "@/src/modules/hr/lib/profile-photo-shared";

function initials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

/** "Ctrl+," on Windows/Linux, "⌘," on a Mac. */
function settingsShortcutLabel(): string {
  if (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)) {
    return "⌘,";
  }
  return "Ctrl+,";
}

/** Ctrl+, (⌘, on a Mac) opens Settings for people who can see it. */
function useSettingsShortcut(enabled: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "," || event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      router.push("/settings");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, router]);
}

/**
 * Signed-in account card at the foot of the sidebar: avatar and first name
 * (the role shows only in the collapsed rail's tooltip), with the
 * account menu opening upward. The collapsed
 * rail shows the avatar only; on phones it sits at the bottom of the
 * navigation drawer. Styles: `nx-sidebar.css` (.nx-user-card, .nx-account-menu).
 */
export function SidebarUserCard() {
  const { user, capabilities, canAny } = useAuth();
  const { isMobile, state, setOpenMobile } = useSidebar();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [shortcut, setShortcut] = useState("Ctrl+,");

  const displayName = user ? `${user.firstName} ${user.lastName}` : "Signed out";
  const shortName = user?.firstName?.trim() || displayName;
  const email = user?.email ?? "";
  const badgeRole = resolveProfileBadgeRole(capabilities?.roleCodes);
  const roleCode = accountRoleCode(capabilities?.roleCodes);
  const role = roleCode ? accountRoleLabel(roleCode) : null;
  const isBoard = user?.employee?.workforceCategory === "BOARD";
  const canOpenSettings = canAny(...SETTINGS_ACCESS_PERMISSIONS);
  const photoVersion = user?.employee?.profilePhoto?.storedFileId;
  const photoSrc =
    user?.employeeId && photoVersion
      ? profilePhotoUrl(user.employeeId, photoVersion)
      : null;

  useSettingsShortcut(canOpenSettings);
  useEffect(() => {
    // After hydration only, so the server and first client render match.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- platform label
    setShortcut(settingsShortcutLabel());
  }, []);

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
                tooltip={role ? `${displayName} · ${role}` : displayName}
                aria-label={`Account menu for ${displayName}`}
                data-testid="profile-badge"
              />
            }
          >
            <span
              className="nx-profile-badge nx-user-card-avatar"
              data-role={badgeRole}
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
            <span className="nx-user-card-text" title={displayName}>
              <span className="nx-user-card-name">{shortName}</span>
            </span>
            <ChevronsUpDown className="nx-user-card-chevron" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? "top" : state === "collapsed" ? "right" : "top"}
            align={isMobile ? "start" : "end"}
            sideOffset={8}
            className="nx-account-menu"
            data-testid="account-menu"
          >
            {email ? (
              <DropdownMenuGroup>
                <DropdownMenuLabel className="nx-account-menu-email">{email}</DropdownMenuLabel>
              </DropdownMenuGroup>
            ) : null}

            <DropdownMenuGroup>
              {user?.employeeId ? (
                <DropdownMenuItem render={<Link href="/me" />} onClick={closeMenus}>
                  <UserRound aria-hidden />
                  My profile
                </DropdownMenuItem>
              ) : null}
              {canOpenSettings ? (
                <DropdownMenuItem render={<Link href="/settings" />} onClick={closeMenus}>
                  <Settings aria-hidden />
                  Settings
                  <DropdownMenuShortcut aria-label={`Shortcut ${shortcut}`}>
                    {shortcut}
                  </DropdownMenuShortcut>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem render={<Link href="/account/security" />} onClick={closeMenus}>
                <ShieldCheck aria-hidden />
                Security &amp; two-step sign-in
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setMenuOpen(false);
                  setChangePasswordOpen(true);
                }}
              >
                <KeyRound aria-hidden />
                Change password
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href="/notifications" />} onClick={closeMenus}>
                <Bell aria-hidden />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <ColorSchemeMenuGroup />
            <DensityMenuGroup />

            <DropdownMenuSeparator />

            <DropdownMenuGroup>
              {!isBoard ? (
                <DropdownMenuItem render={<Link href="/messages/r/new" />} onClick={closeMenus}>
                  <LifeBuoy aria-hidden />
                  Help &amp; requests
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem render={<Link href="/guides" />} onClick={closeMenus} data-testid="menu-guides">
                <BookOpen aria-hidden />
                Guides
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href="/whats-new" />} onClick={closeMenus}>
                <Sparkles aria-hidden />
                What&apos;s new
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href="/privacy" />} onClick={closeMenus}>
                <ShieldQuestion aria-hidden />
                Privacy notice
              </DropdownMenuItem>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() => {
                  setMenuOpen(false);
                  void signOutOtherSessions()
                    .then((result) => toast.success(result.message))
                    .catch(() => toast.error("Couldn't sign out other sessions. Try again."));
                }}
              >
                <MonitorSmartphone aria-hidden />
                Sign out other devices
              </DropdownMenuItem>
              <form action={logout}>
                <DropdownMenuItem
                  variant="destructive"
                  nativeButton
                  render={<button type="submit" className="w-full" />}
                >
                  <LogOut aria-hidden />
                  Log out
                </DropdownMenuItem>
              </form>
            </DropdownMenuGroup>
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
