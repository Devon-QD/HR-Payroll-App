import { cache } from "react";

import { appConfig } from "@/src/config/app.config";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BRAND_ACCENT } from "@/src/lib/theme/brand-accent";
import { loadBrandAccent } from "@/src/modules/admin/data/get-brand-accent";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ORG_LOGO_SETTING_CODE } from "@/src/modules/appearance/lib/org-logo";

/**
 * Live chrome for sidebar / shell / email branding.
 *
 * Customer org identity SoT is Organization (admin Organization form).
 * Product/software label stays on appConfig.
 */
export type ApplicationChrome = {
  /** Product/software label (generic platform name). */
  displayName: string;
  /** Compact org label for sidebar and tight chrome — Organization.shortName. */
  shortName: string;
  /** Full customer organization name. */
  organizationName: string;
  /** Organization code from admin settings. */
  organizationCode: string;
  /** Org brand accent hex (primary / frost sidebar). */
  brandAccent: string;
  /** Version of the uploaded organisation logo (served at /brand-logo?v=), or null. */
  logoVersion: number | null;
};

const organizationIdentitySelect = {
  name: true,
  shortName: true,
  legalName: true,
  code: true,
} as const;

type OrganizationIdentity = {
  name: string;
  shortName: string | null;
  legalName: string | null;
  code: string;
};

/** Logo presence and version only (the image itself is served by /brand-logo). */
async function loadLogoVersion(organizationId: string): Promise<number | null> {
  const rows = await prisma.$queryRaw<Array<{ version: number | null }>>`
    SELECT CASE WHEN (value ? 'data') THEN (value->>'version')::int ELSE NULL END AS version
    FROM "core"."domain_settings"
    WHERE "organizationId" = ${organizationId} AND "settingCode" = ${ORG_LOGO_SETTING_CODE}
    LIMIT 1
  `;
  return rows[0]?.version ?? null;
}

function chromeFromOrganization(
  organization: OrganizationIdentity | null,
  brandAccent: string,
  logoVersion: number | null = null,
): ApplicationChrome {
  const organizationName =
    organization?.name?.trim() ||
    organization?.legalName?.trim() ||
    appConfig.organizationName;

  const organizationCode = organization?.code?.trim() || appConfig.shortName;

  const shortName =
    organization?.shortName?.trim() ||
    organization?.code?.trim() ||
    appConfig.shortName;

  return {
    displayName: appConfig.displayName,
    shortName,
    organizationName,
    organizationCode,
    brandAccent,
    logoVersion,
  };
}

export const getApplicationChrome = cache(
  async (): Promise<ApplicationChrome> => {
    const organizationId = await getSessionOrganizationId();
    const [organization, brandAccent, logoVersion] = await Promise.all([
      organizationId
        ? prisma.organization.findFirst({
            where: { id: organizationId },
            select: organizationIdentitySelect,
          })
        : Promise.resolve(null),
      organizationId
        ? loadBrandAccent(organizationId)
        : Promise.resolve(DEFAULT_BRAND_ACCENT),
      organizationId ? loadLogoVersion(organizationId) : Promise.resolve(null),
    ]);

    return chromeFromOrganization(organization, brandAccent, logoVersion);
  },
);

/**
 * Sign-in screen identity. Uses the signed-in organization when a session
 * exists; otherwise the active organization record so the public page can
 * show the customer name. This does not authorize data access.
 */
export const getLoginBranding = cache(
  async (): Promise<ApplicationChrome> => {
    const organizationId = await getSessionOrganizationId();
    if (organizationId) {
      return getApplicationChrome();
    }

    const organization = await prisma.organization.findFirst({
      where: { isActive: true, archivedAt: null },
      orderBy: { createdAt: "asc" },
      select: { ...organizationIdentitySelect, id: true },
    });

    return chromeFromOrganization(
      organization,
      DEFAULT_BRAND_ACCENT,
      organization ? await loadLogoVersion(organization.id) : null,
    );
  },
);
