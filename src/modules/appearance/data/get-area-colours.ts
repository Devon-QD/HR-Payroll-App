import { cache } from "react";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import {
  AREA_COLOURS_SETTING_CODE,
  DEFAULT_AREA_SETTINGS,
  parseAreaColoursSetting,
  type AppArea,
  type AreaColours,
} from "@/src/lib/theme/area-colours";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/** Reads `ui.area_colours`; no row → on, with the default colours. */
export async function loadAreaColours(organizationId: string): Promise<AreaColours> {
  const row = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: AREA_COLOURS_SETTING_CODE,
      },
    },
    select: { value: true },
  });
  return row ? parseAreaColoursSetting(row.value) : DEFAULT_AREA_SETTINGS;
}

/** Session-scoped area colours for the root layout (no session → defaults). */
export const getAreaColours = cache(async (): Promise<AreaColours> => {
  try {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) return DEFAULT_AREA_SETTINGS;
    return await loadAreaColours(organizationId);
  } catch (error) {
    // Cosmetic; never take the page down over it.
    console.error("Unable to load area colours:", error);
    return DEFAULT_AREA_SETTINGS;
  }
});

/**
 * Stores the area colours in their own DomainSetting row. Creates it on the
 * first save; later saves update only this row.
 */
export async function saveAreaColoursSetting(input: {
  organizationId: string;
  enabled: boolean;
  colours: Record<AppArea, string>;
}): Promise<{ previous: unknown }> {
  const where = {
    organizationId_settingCode: {
      organizationId: input.organizationId,
      settingCode: AREA_COLOURS_SETTING_CODE,
    },
  };
  const existing = await prisma.domainSetting.findUnique({
    where,
    select: { value: true },
  });
  const value = { enabled: input.enabled, ...input.colours };

  await prisma.domainSetting.upsert({
    where,
    update: {
      value,
      version: { increment: 1 },
      status: ConfigurationStatus.ACTIVE,
    },
    create: {
      organizationId: input.organizationId,
      settingCode: AREA_COLOURS_SETTING_CODE,
      moduleKey: "ui",
      name: "Area colours",
      description:
        "Accent colours for the HR, Payroll & Finance and Assets & Settings areas, on top of the organisation theme.",
      dataType: SettingDataType.JSON,
      value,
      status: ConfigurationStatus.ACTIVE,
    },
  });

  return { previous: existing?.value ?? null };
}
