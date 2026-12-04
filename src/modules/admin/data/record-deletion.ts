import { prisma } from "@/lib/prisma";
import { parseRecordDeletion, RECORD_DELETION_SETTING_CODE } from "@/src/modules/admin/lib/record-deletion";

/** Whether this organisation still allows deleting entries made in error. */
export async function isRecordDeletionAllowed(organizationId: string): Promise<boolean> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: RECORD_DELETION_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return true;
  return parseRecordDeletion(row.value).enabled;
}
