import { prisma } from "@/lib/prisma";
import { mixHexToward } from "@/src/modules/appearance/lib/login-colours";
import { APP_AREAS, matchAreaColour, type AppArea } from "@/src/lib/theme/area-colours";
import { DEFAULT_THEME_PALETTE, getThemePalette } from "@/src/lib/theme/palettes";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadAreaColours } from "@/src/modules/appearance/data/get-area-colours";
import { loadOrgTheme } from "@/src/modules/appearance/data/get-org-theme";
import {
  LOGIN_BACKDROP_SETTING_CODE,
  parseLoginBackdropSetting,
  type LoginBackdrop,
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

export type LoginLook = {
  backdrop: LoginBackdrop;
  /** Organisation colour (the theme) and a darker shade for the panel. */
  brandHex: string;
  brandDeepHex: string;
  /** The matched area colours, for the illustration. */
  areaHexes: Record<AppArea, string>;
};

/**
 * Everything the sign-in page needs to look like the organisation even
 * before anyone signs in: its colour, matched area colours and backdrop.
 */
export async function getLoginLook(): Promise<LoginLook> {
  const fallbackBrand = getThemePalette(DEFAULT_THEME_PALETTE).primary;
  const organizationId = await resolvePublicOrganizationId().catch(() => null);
  if (!organizationId) {
    return {
      backdrop: { overlay: "light", tone: "brand", focus: "center", imageVersion: null },
      brandHex: fallbackBrand,
      brandDeepHex: mixHexToward(fallbackBrand, "#0b1220", 0.55),
      areaHexes: Object.fromEntries(APP_AREAS.map((a) => [a, matchAreaColour("#000000", a, fallbackBrand)])) as Record<AppArea, string>,
    };
  }
  const [theme, areas, setting] = await Promise.all([
    loadOrgTheme(organizationId),
    loadAreaColours(organizationId),
    loadLoginBackdropSetting(organizationId),
  ]);
  const brandHex =
    theme.palette === "custom"
      ? (theme.customHex ?? fallbackBrand)
      : getThemePalette(theme.palette).primary;
  return {
    backdrop: {
      overlay: setting.overlay,
      tone: setting.tone,
      focus: setting.focus,
      imageVersion: setting.image ? setting.version : null,
    },
    brandHex,
    brandDeepHex: mixHexToward(brandHex, "#0b1220", 0.55),
    areaHexes: Object.fromEntries(
      APP_AREAS.map((area) => [area, matchAreaColour(areas.colours[area], area, brandHex)]),
    ) as Record<AppArea, string>,
  };
}
