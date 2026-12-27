import { prisma } from "@/lib/prisma";
import { CELEBRATIONS_SETTING_CODE, parseCelebrations } from "@/src/lib/celebrations";
import { requestCache } from "@/src/lib/request-memo";

/** The organisation's switch: Settings → Branding & sign-in page. */
export const celebrationsAllowed = requestCache(async (organizationId: string): Promise<boolean> => {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: CELEBRATIONS_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parseCelebrations(row?.status === "ACTIVE" ? row.value : null);
});

/** Both switches: the organisation's, and this person's own (on Thanks). */
export const getCelebrations = requestCache(async (organizationId: string, userId: string): Promise<{ allowed: boolean; mine: boolean; on: boolean }> => {
  const [allowed, layout] = await Promise.all([
    celebrationsAllowed(organizationId),
    prisma.userHomeLayout.findUnique({ where: { userId }, select: { celebrations: true } }),
  ]);
  const mine = layout?.celebrations ?? true;
  return { allowed, mine, on: allowed && mine };
});
