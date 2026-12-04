import { cache } from "react";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { BRAND_ACCENT_SETTING_CODE } from "@/src/lib/theme/brand-accent";
import {
  DEFAULT_ORG_THEME,
  resolveOrgTheme,
  THEME_PALETTE_SETTING_CODE,
  type OrgTheme,
  type OrgThemePalette,
} from "@/src/lib/theme/palettes";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/**
 * Reads the organisation theme. Both settings are read; neither is written.
 * The legacy `ui.brand_accent` row is only ever read here (additive rule).
 */
export async function loadOrgTheme(organizationId: string): Promise<OrgTheme> {
  const rows = await prisma.domainSetting.findMany({
    where: {
      organizationId,
      settingCode: {
        in: [THEME_PALETTE_SETTING_CODE, BRAND_ACCENT_SETTING_CODE],
      },
    },
    select: { settingCode: true, value: true },
  });

  const theme = rows.find(
    (row) => row.settingCode === THEME_PALETTE_SETTING_CODE,
  );
  const accent = rows.find(
    (row) => row.settingCode === BRAND_ACCENT_SETTING_CODE,
  );

  return resolveOrgTheme({
    themeSetting: theme?.value,
    brandAccentSetting: accent?.value,
  });
}

/** Session-scoped theme for the root layout (no session → EdgeConnect Violet). */
export const getOrgTheme = cache(async (): Promise<OrgTheme> => {
  try {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) {
      return DEFAULT_ORG_THEME;
    }
    return await loadOrgTheme(organizationId);
  } catch (error) {
    // Theme is cosmetic; never take the page down over it.
    console.error("Unable to load organisation theme:", error);
    return DEFAULT_ORG_THEME;
  }
});

/**
 * Stores the organisation theme in its own DomainSetting row
 * (`ui.theme_palette`). Creates the row on first save; later saves update
 * only this row. The brand accent row is not touched.
 */
export async function saveOrgThemePalette(input: {
  organizationId: string;
  palette: OrgThemePalette;
}): Promise<{ previous: OrgThemePalette | null }> {
  const existing = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId: input.organizationId,
        settingCode: THEME_PALETTE_SETTING_CODE,
      },
    },
    select: { value: true },
  });

  await prisma.domainSetting.upsert({
    where: {
      organizationId_settingCode: {
        organizationId: input.organizationId,
        settingCode: THEME_PALETTE_SETTING_CODE,
      },
    },
    update: {
      value: { palette: input.palette },
      version: { increment: 1 },
      status: ConfigurationStatus.ACTIVE,
    },
    create: {
      organizationId: input.organizationId,
      settingCode: THEME_PALETTE_SETTING_CODE,
      moduleKey: "ui",
      name: "Colour theme",
      description:
        "Organisation colour theme (light). One of the preset palettes, or custom to keep the existing brand accent.",
      dataType: SettingDataType.JSON,
      value: { palette: input.palette },
      status: ConfigurationStatus.ACTIVE,
    },
  });

  const previous =
    existing?.value &&
    typeof existing.value === "object" &&
    "palette" in existing.value
      ? ((existing.value as { palette: OrgThemePalette }).palette ?? null)
      : null;

  return { previous };
}
