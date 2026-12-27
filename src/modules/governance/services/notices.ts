import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { NOTICE_SETTING_CODE, parseNoticeSettings, type NoticeSettings } from "@/src/modules/governance/lib/notices";

type Db = Prisma.TransactionClient | typeof prisma;

export async function getNoticeSettings(organizationId: string, db: Db = prisma): Promise<NoticeSettings> {
  const row = await db.domainSetting.findUnique({ where: { organizationId_settingCode: { organizationId, settingCode: NOTICE_SETTING_CODE } }, select: { value: true } });
  return parseNoticeSettings(row?.value);
}

export async function saveNoticeSettings(tx: Prisma.TransactionClient, organizationId: string, settings: NoticeSettings): Promise<void> {
  const value = settings as unknown as Prisma.InputJsonValue;
  await tx.domainSetting.upsert({
    where: { organizationId_settingCode: { organizationId, settingCode: NOTICE_SETTING_CODE } },
    update: { value, version: { increment: 1 } },
    create: { organizationId, settingCode: NOTICE_SETTING_CODE, moduleKey: "workflow", name: "Workflow notices", dataType: "JSON", value },
  });
}
