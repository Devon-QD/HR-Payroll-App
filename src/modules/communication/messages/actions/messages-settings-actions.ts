"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { isMessagesKeyConfigured } from "@/src/modules/communication/messages/lib/message-crypto";
import {
  MESSAGES_SETTING_CODE,
  parseMessagesSettings,
} from "@/src/modules/communication/messages/lib/message-rules";
import { isServedOverHttps } from "@/src/modules/communication/messages/lib/messages-transport";

export type MessagesSettingsState = { status: "idle" | "error" | "success"; message: string };

/**
 * Organisation switch for direct messages (off until switched on) and the
 * retention period. Inserts the setting row the first time; later changes
 * update only this row, which this feature owns. Switching on needs the
 * encryption key and HTTPS.
 */
export async function saveMessagesSettings(
  _prev: MessagesSettingsState,
  formData: FormData,
): Promise<MessagesSettingsState> {
  const actor = await requireActor("administration.manage_domain_setting", "administration.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();
  const retentionRaw = formData.get("retentionDays");
  const value = parseMessagesSettings({
    enabled: formData.get("enabled") === "on",
    retentionDays: retentionRaw && retentionRaw !== "keep" ? Number(retentionRaw) : null,
  });

  if (value.enabled && !isMessagesKeyConfigured()) {
    return { status: "error", message: "Set MESSAGES_ENCRYPTION_KEY on the server first (see the steps on this page)." };
  }
  if (value.enabled && !isServedOverHttps()) {
    return { status: "error", message: "Messages can be switched on only once the app is served over HTTPS." };
  }

  await prisma.$transaction(async (tx) => {
    const before = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: user.organizationId, settingCode: MESSAGES_SETTING_CODE } },
    });
    if (before) {
      await tx.domainSetting.update({ where: { id: before.id }, data: { value, status: "ACTIVE" } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: user.organizationId,
          settingCode: MESSAGES_SETTING_CODE,
          moduleKey: "messages",
          name: "Direct messages",
          description: "Private staff conversations, readable only by their participants. Off by default.",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...(await getAuditRequestMetadata()),
      userId: user.id,
      organizationId: user.organizationId,
      moduleKey: "messages",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: MESSAGES_SETTING_CODE,
      description: `Direct messages ${value.enabled ? "on" : "off"}; retention ${value.retentionDays ? `${value.retentionDays} days` : "keep"}`,
      oldValues: before ? (before.value as object) : null,
      newValues: value,
    });
  });
  revalidatePath("/administration/messages");
  return { status: "success", message: value.enabled ? "Direct messages are on." : "Direct messages are off." };
}
