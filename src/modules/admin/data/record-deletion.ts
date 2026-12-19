import { prisma } from "@/lib/prisma";
import {
  parseRecordDeletion,
  RECORD_DELETION_OFF_MESSAGE,
  RECORD_DELETION_SETTING_CODE,
} from "@/src/modules/admin/lib/record-deletion";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/** Whether this organisation still allows deleting entries made in error. */
export async function isRecordDeletionAllowed(organizationId: string): Promise<boolean> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: RECORD_DELETION_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return true;
  return parseRecordDeletion(row.value).enabled;
}

export type RecordDeletionCheck = { ok: true } | { ok: false; message: string };

/**
 * The one check every permanent delete calls first (Settings → Security
 * switches → "Allow deleting entries made in error"). Returns the plain
 * message for the caller to report in its own result shape.
 */
export async function assertRecordDeletionAllowed(organizationId: string | null | undefined): Promise<RecordDeletionCheck> {
  if (!organizationId) return { ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return (await isRecordDeletionAllowed(organizationId)) ? { ok: true } : { ok: false, message: RECORD_DELETION_OFF_MESSAGE };
}

/** The same check for the signed-in person's organisation (server actions). */
export async function assertSessionRecordDeletionAllowed(): Promise<RecordDeletionCheck> {
  return assertRecordDeletionAllowed(await getSessionOrganizationId());
}
