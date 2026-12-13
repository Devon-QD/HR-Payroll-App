import { prisma } from "@/lib/prisma";
import { APP_AREAS, matchAreaColour, type AppArea } from "@/src/lib/theme/area-colours";
import { DEFAULT_THEME_PALETTE, getThemePalette } from "@/src/lib/theme/palettes";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { loadOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import {
  homeHeaderImage,
  LOGIN_BACKDROP_SETTING_CODE,
  parseLoginBackdropSetting,
  type HomeHeaderImage,
  type LoginBackdropSetting,
} from "@/src/modules/appearance/lib/login-backdrop";

/** The organisation the sign-in page belongs to (signed out: the first active one). */
export async function resolvePublicOrganizationId(): Promise<string | null> {
  const fromSession = await getSessionOrganizationId();
  if (fromSession) return fromSession;
  const organization = await prisma.organization.findFirst({
    where: { isActive: true, archivedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return organization?.id ?? null;
}

export async function loadLoginBackdropSetting(organizationId: string): Promise<LoginBackdropSetting> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: LOGIN_BACKDROP_SETTING_CODE } },
    select: { value: true },
  });
  return parseLoginBackdropSetting(row?.value);
}

/** Settings: the image behind the greeting on Home, for the signed-in organisation. */
export async function getHomeHeaderImage(): Promise<HomeHeaderImage> {
  const organizationId = await getSessionOrganizationId();
  return homeHeaderImage(organizationId ? await loadLoginBackdropSetting(organizationId) : parseLoginBackdropSetting(undefined));
}

export type LoginLook = {
  /** Organisation colour (the theme). */
  brandHex: string;
  /** The matched area colours, for the wash behind the card. */
  areaHexes: Record<AppArea, string>;
};

/**
 * Everything the sign-in page needs to look like the organisation even
 * before anyone signs in: its colour and matched area colours.
 */
export async function getLoginLook(): Promise<LoginLook> {
  const fallbackBrand = getThemePalette(DEFAULT_THEME_PALETTE).primary;
  const organizationId = await resolvePublicOrganizationId().catch(() => null);
  if (!organizationId) {
    return {
      brandHex: fallbackBrand,
      areaHexes: Object.fromEntries(APP_AREAS.map((a) => [a, matchAreaColour("#000000", a, fallbackBrand)])) as Record<AppArea, string>,
    };
  }
  const [theme, areas] = await Promise.all([
    loadOrgTheme(organizationId),
    loadAreaColours(organizationId),
  ]);
  const brandHex =
    theme.palette === "custom"
      ? (theme.customHex ?? fallbackBrand)
      : getThemePalette(theme.palette).primary;
  return {
    brandHex,
    areaHexes: Object.fromEntries(
      APP_AREAS.map((area) => [area, matchAreaColour(areas.colours[area], area, brandHex)]),
    ) as Record<AppArea, string>,
  };
}
