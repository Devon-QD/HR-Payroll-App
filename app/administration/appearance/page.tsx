import type { Metadata } from "next";
import { Palette } from "lucide-react";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { AlertRotationForm } from "@/src/modules/appearance/components/alert-rotation-form";
import { AppearanceForm } from "@/src/modules/appearance/components/appearance-form";
import { AreaColoursForm } from "@/src/modules/appearance/components/area-colours-form";
import { HomeHeaderImageForm } from "@/src/modules/appearance/components/home-header-image-form";
import { getAlertRotation } from "@/src/modules/appearance/data/get-alert-rotation";
import { getHomeHeaderImage } from "@/src/modules/appearance/data/get-login-backdrop";
import { getAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { getMotionMode } from "@/src/modules/appearance/data/get-motion-mode";
import { MotionForm } from "@/src/modules/appearance/components/motion-form";
import { getOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { DEFAULT_THEME_PALETTE, getThemePalette } from "@/src/lib/theme/palettes";

export const metadata: Metadata = {
  title: "Branding & sign-in page",
};

export const dynamic = "force-dynamic";

/** Settings → Appearance: organisation colour theme and area colours (administration.view). */
export default async function AppearancePage() {
  const [theme, areaColours, capabilities, homeImage, motionMode, alertRotation] = await Promise.all([
    getOrgTheme(),
    getAreaColours(),
    getUserCapabilities(),
    getHomeHeaderImage(),
    getMotionMode(),
    getAlertRotation(),
  ]);

  const canEdit = Boolean(
    capabilities?.canAny(
      "administration.manage",
      "administration.manage_organization",
    ),
  );

  return (
    <SettingsSectionChrome
      title="Branding & sign-in page"
      description="Home header image, colour theme, area colours, animations and rotating alerts. The sign-in page uses your colour theme. Everyone sees the same."
      icon={Palette}
    >
      <div className="space-y-8">
        {/* No organisation logo card: EdgeConnect is the only brand mark
            (owner, 4 Dec 2026). A logo uploaded earlier stays stored in
            domain_settings (organization.logo), unused; OrgLogoForm and
            /brand-logo are kept so it can come back without data loss. */}
        <HomeHeaderImageForm image={homeImage} canEdit={canEdit} />
        <AppearanceForm theme={theme} canEdit={canEdit} />
        <AreaColoursForm
          settings={areaColours}
          canEdit={canEdit}
          brandHex={theme.palette === "custom" && theme.customHex ? theme.customHex : getThemePalette(theme.palette === "custom" ? DEFAULT_THEME_PALETTE : theme.palette).primary}
        />
        <MotionForm mode={motionMode} canEdit={canEdit} />
        <AlertRotationForm rotation={alertRotation} canEdit={canEdit} />
      </div>
    </SettingsSectionChrome>
  );
}
