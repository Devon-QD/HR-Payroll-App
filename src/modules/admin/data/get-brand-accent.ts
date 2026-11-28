import { cache } from "react";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import {
  BRAND_ACCENT_SETTING_CODE,
  DEFAULT_BRAND_ACCENT,
  parseBrandAccentSetting,
  resolveBrandAccentHex,
} from "@/src/lib/theme/brand-accent";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export async function loadBrandAccent(
  organizationId: string,
): Promise<string> {
  const row = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: BRAND_ACCENT_SETTING_CODE,
      },
    },
    select: { value: true },
  });
  return parseBrandAccentSetting(row?.value);
}

export async function saveBrandAccent(input: {
  organizationId: string;
  hex: string;
}): Promise<string> {
  const hex = resolveBrandAccentHex(input.hex);

  await prisma.domainSetting.upsert({
    where: {
      organizationId_settingCode: {
        organizationId: input.organizationId,
        settingCode: BRAND_ACCENT_SETTING_CODE,
      },
    },
    update: {
      value: { hex },
      version: { increment: 1 },
      status: ConfigurationStatus.ACTIVE,
      name: "Brand accent colour",
    },
    create: {
      organizationId: input.organizationId,
      settingCode: BRAND_ACCENT_SETTING_CODE,
      moduleKey: "ui",
      name: "Brand accent colour",
      description:
        "Organization brand accent used for primary buttons, links, and the light frosted sidebar.",
      dataType: SettingDataType.JSON,
      value: { hex },
      status: ConfigurationStatus.ACTIVE,
    },
  });

  return hex;
}

/** Session-scoped brand accent for layout chrome. */
export const getBrandAccent = cache(async (): Promise<string> => {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return DEFAULT_BRAND_ACCENT;
  }
  return loadBrandAccent(organizationId);
});
