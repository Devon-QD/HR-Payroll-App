import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  CALENDAR_ART_IMAGE_PREFIX,
  CALENDAR_ART_SETTING_CODE,
  parseCalendarArtImage,
  parseCalendarArtIndex,
  type CalendarArtImage,
  type CalendarArtIndex,
  type CalendarArtSlot,
} from "@/src/modules/appearance/lib/calendar-art";

export async function loadCalendarArtIndex(organizationId: string): Promise<CalendarArtIndex> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: CALENDAR_ART_SETTING_CODE } },
    select: { value: true },
  });
  return parseCalendarArtIndex(row?.value);
}

/** The switch and which pictures were uploaded, for the signed-in organisation (no image bytes). */
export async function getCalendarArt(): Promise<CalendarArtIndex> {
  const organizationId = await getSessionOrganizationId();
  return organizationId ? loadCalendarArtIndex(organizationId) : parseCalendarArtIndex(undefined);
}

export async function loadCalendarArtImage(organizationId: string, slot: CalendarArtSlot): Promise<CalendarArtImage | null> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: `${CALENDAR_ART_IMAGE_PREFIX}${slot}` } },
    select: { value: true },
  });
  return parseCalendarArtImage(row?.value);
}
