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
import { prepareReportLogo } from "@/src/modules/reports/lib/prepare-report-logo";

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
    return logo ? await prepareReportLogo(Buffer.from(logo.data, "base64")) : null;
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
