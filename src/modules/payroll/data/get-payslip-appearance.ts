import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ORG_LOGO_SETTING_CODE } from "@/src/modules/appearance/lib/org-logo";
import {
  DEFAULT_PAYSLIP_APPEARANCE,
  parsePayslipAppearanceSettings,
  PAYSLIP_APPEARANCE_SETTING_CODE,
  resolvePayslipWatermarkSrc,
  type PayslipAppearanceSettings,
} from "@/src/modules/payroll/lib/payslip-appearance";

export type PayslipPresentation = {
  watermarkSrc: string | null;
  logoSrc: string | null;
  showAnnualTd1Deductions: boolean;
  lineDetails: PayslipAppearanceSettings["lineDetails"];
  showSoftwareAttribution: boolean;
  printFormat: PayslipAppearanceSettings["printFormat"];
};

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
        "Payslip watermark, print format, and display lines — organisation setting.",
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

async function loadOrgLogoSrc(organizationId: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<Array<{ version: number | null }>>`
    SELECT CASE WHEN (value ? 'data') THEN (value->>'version')::int ELSE NULL END AS version
    FROM "core"."domain_settings"
    WHERE "organizationId" = ${organizationId} AND "settingCode" = ${ORG_LOGO_SETTING_CODE}
    LIMIT 1
  `;
  const version = rows[0]?.version;
  if (version == null || !Number.isFinite(version)) {
    return null;
  }
  return `/brand-logo?v=${version}`;
}

function presentationFrom(
  settings: PayslipAppearanceSettings,
  logoSrc: string | null,
): PayslipPresentation {
  return {
    watermarkSrc: resolvePayslipWatermarkSrc(settings),
    logoSrc,
    showAnnualTd1Deductions: settings.displayAnnualTd1Deductions,
    lineDetails: settings.lineDetails,
    showSoftwareAttribution: settings.showSoftwareAttribution,
    printFormat: settings.printFormat,
  };
}

/** Watermark, logo, and display toggles for the shared payslip. */
/**
 * Pay engine step 2: background pay jobs have no signed-in session, so they
 * name the organisation whose payslip look to use while they recalculate.
 */
const jobOrganization = new AsyncLocalStorage<string>();

export function withPayslipOrganization<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
  return jobOrganization.run(organizationId, work);
}

export const getSessionPayslipPresentation = cache(
  async (): Promise<PayslipPresentation> => {
    try {
      const organizationId = jobOrganization.getStore() ?? (await getSessionOrganizationId());
      if (!organizationId) {
        return presentationFrom(DEFAULT_PAYSLIP_APPEARANCE, null);
      }
      const [settings, logoSrc] = await Promise.all([
        loadPayslipAppearanceSettings(organizationId),
        loadOrgLogoSrc(organizationId),
      ]);
      return presentationFrom(settings, logoSrc);
    } catch {
      return presentationFrom(DEFAULT_PAYSLIP_APPEARANCE, null);
    }
  },
);

/** Session-scoped watermark URL for payslip rendering (null = hidden). */
export const getSessionPayslipWatermarkSrc = cache(
  async (): Promise<string | null> => {
    const presentation = await getSessionPayslipPresentation();
    return presentation.watermarkSrc;
  },
);

/** Org-scoped watermark for batch / script recalculation (no session). */
export async function getPayslipWatermarkSrcForOrganization(
  organizationId: string,
): Promise<string | null> {
  const settings = await loadPayslipAppearanceSettings(organizationId);
  return resolvePayslipWatermarkSrc(settings);
}
