import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import {
  DEFAULT_DOCUMENT_REMINDERS,
  DOCUMENT_REMINDERS_SETTING_CODE,
  parseDocumentReminders,
  type DocumentReminderSettings,
} from "@/src/modules/hr/lib/document-expiry";

/** When document reminders go out and to whom (Settings → Employment setup). */
export const getDocumentReminders = requestCache(
  async (organizationId: string | null | undefined): Promise<DocumentReminderSettings> => {
    if (!organizationId) return DEFAULT_DOCUMENT_REMINDERS;
    const row = await prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId, settingCode: DOCUMENT_REMINDERS_SETTING_CODE } },
      select: { value: true, status: true },
    });
    return row?.status === "ACTIVE" ? parseDocumentReminders(row.value) : DEFAULT_DOCUMENT_REMINDERS;
  },
);
