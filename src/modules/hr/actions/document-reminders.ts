"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getDocumentReminders } from "@/src/modules/hr/data/document-reminders";
import {
  describeDocumentReminders,
  DOCUMENT_REMINDERS_SETTING_CODE,
  readDocumentReminders,
} from "@/src/modules/hr/lib/document-expiry";

export type DocumentRemindersState = { status: "idle" | "error" | "success"; message: string };

/** When document reminders go out and who gets them. Audited. */
export async function setDocumentReminders(
  _previous: DocumentRemindersState,
  formData: FormData,
): Promise<DocumentRemindersState> {
  const actor = await requireActor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const read = readDocumentReminders(formData);
  if (!read.ok) return { status: "error", message: read.message };
  const before = await getDocumentReminders(organizationId);
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: DOCUMENT_REMINDERS_SETTING_CODE } },
      update: { value: read.settings, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: DOCUMENT_REMINDERS_SETTING_CODE,
        moduleKey: "hr",
        name: "Document expiry reminders",
        description: "When reminders go out for licences, permits, certificates and training that run out, and who gets them.",
        dataType: SettingDataType.JSON,
        value: read.settings,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: DOCUMENT_REMINDERS_SETTING_CODE,
      description: `Document expiry reminders changed: ${describeDocumentReminders(read.settings)}.`,
      oldValues: before,
      newValues: read.settings,
      ...metadata,
    });
  });
  revalidatePath("/settings/employment");
  revalidatePath("/", "layout");
  return { status: "success", message: "Saved. Reminders follow this from the next check." };
}
