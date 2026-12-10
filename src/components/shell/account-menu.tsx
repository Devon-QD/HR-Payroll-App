"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  KeyRound,
  LogOut,
  Maximize2,
  MonitorSmartphone,
  PanelLeft,
  PanelLeftDashed,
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import "@/components/ui/nx-profile-badge.css";
import "@/src/components/layout/nx-sidebar.css";
import { ProductSignature } from "@/src/components/brand/product-signature";
import { ColorSchemeMenuGroup } from "@/src/components/layout/color-scheme-menu";
import { DensityMenuGroup } from "@/src/components/layout/density-menu";
import { MotionMenuGroup } from "@/src/components/layout/motion-menu";
import { accountRoleCode, accountRoleLabel } from "@/src/components/layout/account-role";
import { useShell } from "@/src/components/shell/shell-context";
import { resolveProfileBadgeRole } from "@/src/config/profile-badge";
import { SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";
import { NAV_MODE_LABELS, NAV_MODES, parseNavMode, type NavMode } from "@/src/lib/shell/shell-preferences";
import { ChangePasswordDialog } from "@/src/modules/auth/components/change-password-dialog";
import { logout } from "@/src/modules/auth/actions/login";
import { signOutOtherSessions } from "@/src/modules/auth/actions/manage-own-sessions";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { profilePhotoUrl } from "@/src/modules/hr/lib/profile-photo-shared";

function initials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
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

const MODE_ICON: Record<NavMode, typeof PanelLeft> = {
  expanded: PanelLeft,
  compact: PanelLeftDashed,
  focus: Maximize2,
};

/**
 * The signed-in account, top right of the header: profile, security,
 * appearance (colour scheme, layout density, motion), navigation layout,
 * help, sign out, and the product attribution with the running version.
 */
export function AccountMenu() {
  const { user, capabilities, canAny } = useAuth();
  const { mode, setMode, isPhone } = useShell();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  const displayName = user ? `${user.firstName} ${user.lastName}` : "Signed out";
  const email = user?.email ?? "";
  const badgeRole = resolveProfileBadgeRole(capabilities?.roleCodes);
  const roleCode = accountRoleCode(capabilities?.roleCodes);
  const role = roleCode ? accountRoleLabel(roleCode) : null;
  const canOpenSettings = canAny(...SETTINGS_ACCESS_PERMISSIONS);
  const photoVersion = user?.employee?.profilePhoto?.storedFileId;
  const photoUrl =
    user?.employeeId && photoVersion ? profilePhotoUrl(user.employeeId, photoVersion, 64) : null;
  // A photo that fails to load (file missing) falls back to initials.
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const photoSrc = photoUrl && photoUrl !== failedPhoto ? photoUrl : null;

  useSettingsShortcut(canOpenSettings);

  const close = () => setMenuOpen(false);

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className="ec-icon-btn size-10! rounded-full!"
              aria-label={`Account menu for ${displayName}`}
              title={role ? `${displayName} · ${role}` : displayName}
              data-testid="profile-badge"
            />
          }
        >
          <span className="nx-profile-badge nx-user-card-avatar size-8!" data-role={badgeRole} aria-hidden>
            {photoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
              <img
                src={photoSrc}
                alt=""
                width={32}
                height={32}
                className="size-full rounded-full object-cover"
                onError={() => setFailedPhoto(photoSrc)}
                // The error can fire before hydration; check once mounted.
                ref={(img) => {
                  if (img?.complete && img.naturalWidth === 0) setFailedPhoto(photoSrc);
                }}
              />
            ) : user ? (
              initials(user.firstName, user.lastName)
            ) : (
              "?"
            )}
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="bottom"
          align="end"
          sideOffset={8}
          className="nx-account-menu max-h-[calc(100dvh-4.5rem)] w-[17.5rem]! overflow-y-auto"
          data-testid="account-menu"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2.5 pt-2 pb-1">
              <span className="block truncate text-sm font-semibold text-heading">{displayName}</span>
              {role ? <span className="block truncate text-xs font-normal text-muted-foreground">{role}</span> : null}
            </DropdownMenuLabel>
            {email ? <DropdownMenuLabel className="nx-account-menu-email pt-0!">{email}</DropdownMenuLabel> : null}
          </DropdownMenuGroup>

          <DropdownMenuGroup>
            {user?.employeeId ? (
              <DropdownMenuItem render={<Link href="/me" />} onClick={close}>
                <UserRound aria-hidden />
                My profile
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem render={<Link href="/account/security" />} onClick={close}>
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
          </DropdownMenuGroup>

          <DropdownMenuSeparator />
          <ColorSchemeMenuGroup />
          <DensityMenuGroup />
          {!isPhone ? (
            <DropdownMenuGroup>
              <DropdownMenuLabel>Navigation</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={mode} onValueChange={(value) => setMode(parseNavMode(value))}>
                {NAV_MODES.map((option) => {
                  const Icon = MODE_ICON[option];
                  return (
                    <DropdownMenuRadioItem
                      key={option}
                      value={option}
                      closeOnClick={false}
                      data-testid={`nav-mode-${option}`}
                    >
                      <Icon aria-hidden />
                      {NAV_MODE_LABELS[option]}
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          ) : null}
          <MotionMenuGroup />

          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem render={<Link href="/guides" />} onClick={close} data-testid="menu-guides">
              <BookOpen aria-hidden />
              Guides
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/whats-new" />} onClick={close}>
              <Sparkles aria-hidden />
              What&apos;s new
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/privacy" />} onClick={close}>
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
              <DropdownMenuItem variant="destructive" nativeButton render={<button type="submit" className="w-full" />}>
                <LogOut aria-hidden />
                Log out
              </DropdownMenuItem>
            </form>
          </DropdownMenuGroup>

          <DropdownMenuSeparator />
          <div className="px-2 pt-1 pb-1.5" data-testid="account-product-info">
            <ProductSignature />
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
    </>
  );
}
