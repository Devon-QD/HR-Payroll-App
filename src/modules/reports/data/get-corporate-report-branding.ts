import { readFile } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/prisma";
import { getThemePalette } from "@/src/lib/theme/palettes";
import type {
  CorporateReportBranding,
  CorporateReportLogo,
} from "@/src/lib/xlsx-corporate-report";
import { loadOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import {
  ORG_LOGO_SETTING_CODE,
  parseOrgLogoSetting,
} from "@/src/modules/appearance/lib/org-logo";
import { loadPayslipAppearanceSettings } from "@/src/modules/payroll/data/get-payslip-appearance";
import {
  DEFAULT_PAYSLIP_WATERMARK_SRC,
  type PayslipAppearanceSettings,
} from "@/src/modules/payroll/lib/payslip-appearance";
import { resolvePayslipWatermarkAbsolutePath } from "@/src/modules/payroll/lib/store-payslip-watermark";
import { prepareReportLogo } from "@/src/modules/reports/lib/prepare-report-logo";

/** The image payslips show behind their figures, in full colour. */
async function readPayslipImage(
  settings: PayslipAppearanceSettings,
): Promise<Buffer | null> {
  if (settings.watermarkMode === "none") return null;
  return readFile(
    settings.watermarkMode === "custom" && settings.customStorageKey
      ? resolvePayslipWatermarkAbsolutePath(settings.customStorageKey)
      : path.join(process.cwd(), "public", DEFAULT_PAYSLIP_WATERMARK_SRC),
  );
}

/**
 * The logo payslips carry: the one in Settings → Appearance when there is
 * one, otherwise the payslip image.
 */
async function loadLogo(organizationId: string): Promise<CorporateReportLogo | null> {
  try {
    const row = await prisma.domainSetting.findUnique({
      where: {
        organizationId_settingCode: {
          organizationId,
          settingCode: ORG_LOGO_SETTING_CODE,
        },
      },
      select: { value: true },
    });
    const logo = parseOrgLogoSetting(row?.value);
    const bytes = logo
      ? Buffer.from(logo.data, "base64")
      : await readPayslipImage(await loadPayslipAppearanceSettings(organizationId));
    return bytes ? await prepareReportLogo(bytes) : null;
  } catch (error) {
    // A bad logo must not block a payroll download.
    console.error("Unable to prepare the report logo:", error);
    return null;
  }
}

/**
 * Branding for official reports: the same logo payslips use and the colour
 * theme from Settings → Appearance. Nothing extra to configure.
 */
export async function getCorporateReportBranding(
  organizationId: string,
): Promise<CorporateReportBranding> {
  const [organization, logo, theme] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true, legalName: true },
    }),
    loadLogo(organizationId),
    loadOrgTheme(organizationId).catch(() => null),
  ]);

  return {
    organizationName: organization.legalName?.trim() || organization.name,
    logo,
    primaryColor: !theme
      ? null
      : theme.palette === "custom"
        ? theme.customHex
        : getThemePalette(theme.palette).primary,
  };
}
