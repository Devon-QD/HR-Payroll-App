import { cache } from "react";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  DEFAULT_PAYSLIP_APPEARANCE,
  parsePayslipAppearanceSettings,
  PAYSLIP_APPEARANCE_SETTING_CODE,
  resolvePayslipWatermarkSrc,
  type PayslipAppearanceSettings,
} from "@/src/modules/payroll/lib/payslip-appearance";

export async function loadPayslipAppearanceSettings(
  organizationId: string,
): Promise<PayslipAppearanceSettings> {
  const row = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: PAYSLIP_APPEARANCE_SETTING_CODE,
      },
    },
    select: { value: true },
  });
  return parsePayslipAppearanceSettings(row?.value);
}

export async function savePayslipAppearanceSettings(input: {
  organizationId: string;
  settings: PayslipAppearanceSettings;
}): Promise<PayslipAppearanceSettings> {
  const normalized = parsePayslipAppearanceSettings({
    ...input.settings,
    updatedAt: new Date().toISOString(),
  });

  await prisma.domainSetting.upsert({
    where: {
      organizationId_settingCode: {
        organizationId: input.organizationId,
        settingCode: PAYSLIP_APPEARANCE_SETTING_CODE,
      },
    },
    update: {
      value: normalized,
      version: { increment: 1 },
      status: ConfigurationStatus.ACTIVE,
      name: "Payslip appearance",
    },
    create: {
      organizationId: input.organizationId,
      settingCode: PAYSLIP_APPEARANCE_SETTING_CODE,
      moduleKey: "payroll",
      name: "Payslip appearance",
      description:
        "Payslip background watermark image — default brand mark, custom upload, or none.",
      dataType: SettingDataType.JSON,
      value: normalized,
      status: ConfigurationStatus.ACTIVE,
    },
  });

  return normalized;
}

export type PayslipAppearancePageData = {
  settings: PayslipAppearanceSettings;
  previewSrc: string | null;
  defaults: PayslipAppearanceSettings;
};

export async function getPayslipAppearancePageData(
  organizationId: string,
): Promise<PayslipAppearancePageData> {
  const settings = await loadPayslipAppearanceSettings(organizationId);
  return {
    settings,
    previewSrc: resolvePayslipWatermarkSrc(settings),
    defaults: DEFAULT_PAYSLIP_APPEARANCE,
  };
}

/** Session-scoped watermark URL for payslip rendering (null = hidden). */
export const getSessionPayslipWatermarkSrc = cache(
  async (): Promise<string | null> => {
    try {
      const organizationId = await getSessionOrganizationId();
      if (!organizationId) {
        return resolvePayslipWatermarkSrc(DEFAULT_PAYSLIP_APPEARANCE);
      }
      const settings = await loadPayslipAppearanceSettings(organizationId);
      return resolvePayslipWatermarkSrc(settings);
    } catch {
      // Scripts / non-request contexts have no session cookies.
      return resolvePayslipWatermarkSrc(DEFAULT_PAYSLIP_APPEARANCE);
    }
  },
);

/** Org-scoped watermark for batch / script recalculation (no session). */
export async function getPayslipWatermarkSrcForOrganization(
  organizationId: string,
): Promise<string | null> {
  const settings = await loadPayslipAppearanceSettings(organizationId);
  return resolvePayslipWatermarkSrc(settings);
}
