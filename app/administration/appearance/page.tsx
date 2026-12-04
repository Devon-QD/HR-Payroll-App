import type { Metadata } from "next";
import { Palette } from "lucide-react";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { AppearanceForm } from "@/src/modules/appearance/components/appearance-form";
import { AreaColoursForm } from "@/src/modules/appearance/components/area-colours-form";
import { LoginBackdropForm } from "@/src/modules/appearance/components/login-backdrop-form";
import { LoginLayoutForm } from "@/src/modules/appearance/components/login-layout-form";
import { OrgLogoForm } from "@/src/modules/appearance/components/org-logo-form";
import { getLoginLook } from "@/src/modules/appearance/data/get-login-backdrop";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { getAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { getOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { DEFAULT_THEME_PALETTE, getThemePalette } from "@/src/lib/theme/palettes";

export const metadata: Metadata = {
  title: "Appearance",
};

export const dynamic = "force-dynamic";

/** Settings → Appearance: organisation colour theme and area colours (administration.view). */
export default async function AppearancePage() {
  const [theme, areaColours, capabilities, chrome, loginLook] = await Promise.all([
    getOrgTheme(),
    getAreaColours(),
    getUserCapabilities(),
    getApplicationChrome(),
    getLoginLook(),
  ]);

  const canEdit = Boolean(
    capabilities?.canAny(
      "administration.manage",
      "administration.manage_organization",
    ),
  );

  return (
    <SettingsSectionChrome
      title="Appearance"
      description="The organisation's logo, sign-in background and layout, colour theme and area colours. Everyone sees the same."
      icon={Palette}
    >
      <div className="space-y-8">
        <OrgLogoForm logoVersion={chrome.logoVersion} logoOnTile={chrome.logoOnTile} canEdit={canEdit} />
        <LoginBackdropForm
          backdrop={loginLook.backdrop}
          brandHex={loginLook.brandHex}
          brandDeepHex={loginLook.brandDeepHex}
          areaHexes={loginLook.areaHexes}
          canEdit={canEdit}
        />
        <LoginLayoutForm layout={loginLook.layout} look={loginLook} canEdit={canEdit} />
        <AppearanceForm theme={theme} canEdit={canEdit} />
        <AreaColoursForm
          settings={areaColours}
          canEdit={canEdit}
          brandHex={theme.palette === "custom" && theme.customHex ? theme.customHex : getThemePalette(theme.palette === "custom" ? DEFAULT_THEME_PALETTE : theme.palette).primary}
        />
      </div>
    </SettingsSectionChrome>
  );
}
