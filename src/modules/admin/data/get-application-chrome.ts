import { cache } from "react";

import { appConfig } from "@/src/config/app.config";
import { environmentLabel } from "@/src/config/brand";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BRAND_ACCENT } from "@/src/lib/theme/brand-accent";
import { loadBrandAccent } from "@/src/modules/admin/data/get-brand-accent";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { ORG_LOGO_SETTING_CODE } from "@/src/modules/appearance/lib/org-logo";
import {
  DEFAULT_REGISTRY_SETTINGS,
  REGISTRY_SETTING_CODE,
  parseRegistrySettings,
} from "@/src/modules/registry/lib/registry-rules";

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
  /** Show the logo on a white tile (off = transparent, as uploaded). */
  logoOnTile: boolean;
  /** "Staging" etc. from APP_ENVIRONMENT; null in production (no badge). */
  environmentLabel: string | null;
  /** Registry workspace: on/off and the organisation's name for it. */
  /** `off`: Registry capabilities switched off (R4). */
  registry: { enabled: boolean; label: string; off?: string[] };
  /**
   * Settings → Security switches → "Allow deleting entries made in error".
   * Off hides Delete buttons (the actions refuse on their own as well).
   */
  recordDeletionAllowed: boolean;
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

/** Logo presence, version and tile choice only (the image itself is served by /brand-logo). */
async function loadLogoVersion(organizationId: string): Promise<{ version: number | null; tile: boolean }> {
  const rows = await prisma.$queryRaw<Array<{ version: number | null; tile: boolean | null }>>`
    SELECT CASE WHEN (value ? 'data') THEN (value->>'version')::int ELSE NULL END AS version,
           COALESCE((value->>'tile')::boolean, false) AS tile
    FROM "core"."domain_settings"
    WHERE "organizationId" = ${organizationId} AND "settingCode" = ${ORG_LOGO_SETTING_CODE}
    LIMIT 1
  `;
  return { version: rows[0]?.version ?? null, tile: rows[0]?.tile ?? false };
}

async function loadRegistryChrome(organizationId: string): Promise<ApplicationChrome["registry"]> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: REGISTRY_SETTING_CODE } },
    select: { value: true, status: true },
  });
  const settings = row && row.status === "ACTIVE" ? parseRegistrySettings(row.value) : DEFAULT_REGISTRY_SETTINGS;
  return { enabled: settings.enabled, label: settings.displayName, off: settings.off };
}

const REGISTRY_OFF: ApplicationChrome["registry"] = {
  enabled: false,
  label: DEFAULT_REGISTRY_SETTINGS.displayName,
};

function chromeFromOrganization(
  organization: OrganizationIdentity | null,
  brandAccent: string,
  logo: { version: number | null; tile: boolean } = { version: null, tile: false },
  registry: ApplicationChrome["registry"] = REGISTRY_OFF,
  recordDeletionAllowed = true,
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
    logoVersion: logo.version,
    logoOnTile: logo.tile,
    environmentLabel: environmentLabel(),
    registry,
    recordDeletionAllowed,
  };
}

export const getApplicationChrome = cache(
  async (): Promise<ApplicationChrome> => {
    const organizationId = await getSessionOrganizationId();
    const [organization, brandAccent, logo, registry, recordDeletionAllowed] = await Promise.all([
      organizationId
        ? prisma.organization.findFirst({
            where: { id: organizationId },
            select: organizationIdentitySelect,
          })
        : Promise.resolve(null),
      organizationId
        ? loadBrandAccent(organizationId)
        : Promise.resolve(DEFAULT_BRAND_ACCENT),
      organizationId ? loadLogoVersion(organizationId) : Promise.resolve({ version: null, tile: false }),
      organizationId ? loadRegistryChrome(organizationId).catch(() => REGISTRY_OFF) : Promise.resolve(REGISTRY_OFF),
      organizationId ? isRecordDeletionAllowed(organizationId).catch(() => true) : Promise.resolve(true),
    ]);

    return chromeFromOrganization(organization, brandAccent, logo, registry, recordDeletionAllowed);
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
      organization ? await loadLogoVersion(organization.id) : undefined,
    );
  },
);
