import type { Metadata } from "next";
import { Palette } from "lucide-react";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { AppearanceForm } from "@/src/modules/appearance/components/appearance-form";
import { AreaColoursForm } from "@/src/modules/appearance/components/area-colours-form";
import { OrgLogoForm } from "@/src/modules/appearance/components/org-logo-form";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { getAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { getOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getThemePalette } from "@/src/lib/theme/palettes";

export const metadata: Metadata = {
  title: "Appearance",
};

export const dynamic = "force-dynamic";

/** Settings → Appearance: organisation colour theme and area colours (administration.view). */
export default async function AppearancePage() {
  const [theme, areaColours, capabilities, chrome] = await Promise.all([
    getOrgTheme(),
    getAreaColours(),
    getUserCapabilities(),
    getApplicationChrome(),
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
      description="The organisation's colour theme and area colours. Everyone sees the same colours."
      icon={Palette}
    >
      <div className="space-y-8">
        <OrgLogoForm logoVersion={chrome.logoVersion} canEdit={canEdit} />
        <AppearanceForm theme={theme} canEdit={canEdit} />
        <AreaColoursForm
          settings={areaColours}
          canEdit={canEdit}
          brandHex={theme.palette === "custom" && theme.customHex ? theme.customHex : getThemePalette(theme.palette === "custom" ? "trust" : theme.palette).primary}
        />
      </div>
    </SettingsSectionChrome>
  );
}
