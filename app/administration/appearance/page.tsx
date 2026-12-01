import type { Metadata } from "next";
import { Palette } from "lucide-react";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { AppearanceForm } from "@/src/modules/appearance/components/appearance-form";
import { getOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Appearance",
};

export const dynamic = "force-dynamic";

/** Settings → Appearance: organisation colour theme (administration.view). */
export default async function AppearancePage() {
  const [theme, capabilities] = await Promise.all([
    getOrgTheme(),
    getUserCapabilities(),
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
      description="The organisation's colour theme. Everyone sees the same theme."
      icon={Palette}
    >
      <AppearanceForm theme={theme} canEdit={canEdit} />
    </SettingsSectionChrome>
  );
}
