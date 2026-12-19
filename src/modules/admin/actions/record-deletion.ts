"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { RECORD_DELETION_SETTING_CODE } from "@/src/modules/admin/lib/record-deletion";

export type RecordDeletionState = { status: "idle" | "error" | "success"; message: string };

/** Switch deleting on (testing) or off (audit). Administrators only; audited. */
export async function setRecordDeletion(_previous: RecordDeletionState, formData: FormData): Promise<RecordDeletionState> {
  const actor = await requireActor("administration.manage", "administration.manage_domain_setting");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const enabled = formData.get("enabled") === "on";
  const before = await isRecordDeletionAllowed(organizationId);
  if (before === enabled) return { status: "success", message: enabled ? "Deleting is already on." : "Deleting is already off." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: RECORD_DELETION_SETTING_CODE } },
      update: { value: { enabled }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: RECORD_DELETION_SETTING_CODE,
        moduleKey: "admin",
        name: "Deleting records",
        description: "Whether cases, help requests, expense claims and policies made in error can be deleted (off for audit).",
        dataType: SettingDataType.JSON,
        value: { enabled },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "admin",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: RECORD_DELETION_SETTING_CODE,
      description: enabled ? "Switched deleting records ON (testing)." : "Switched deleting records OFF (audit).",
      oldValues: { enabled: before },
      newValues: { enabled },
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: enabled ? "Deleting is on." : "Deleting is off. Nothing can be deleted until it is switched back on." };
}
