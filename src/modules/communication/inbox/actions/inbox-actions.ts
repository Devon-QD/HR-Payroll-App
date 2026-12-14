"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser, requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getInbox } from "@/src/modules/communication/inbox/data/get-inbox";
import {
  DIGEST_SETTING_CODE,
  preferencesFromForm,
} from "@/src/modules/communication/inbox/lib/notification-preferences";

export type InboxFormState = { status: "idle" | "error" | "success"; message: string };

const ITEM_KEY = /^[a-z-]+:[A-Za-z0-9_:.-]{1,200}$/;

/** Unread "To do" count for the sidebar badge (polled). */
export async function fetchInboxBadge(): Promise<{ unread: number; todo: number } | null> {
  const user = await getCurrentUser();
  if (!user?.isActive) return null;
  try {
    const inbox = await getInbox();
    return { unread: inbox.counts.unread, todo: inbox.counts.todo };
  } catch {
    return null;
  }
}

/** The viewer opened an item: it stops counting as unread. */
export async function markInboxItemRead(itemKey: string): Promise<void> {
  if (!ITEM_KEY.test(itemKey)) return;
  const user = await requireCurrentUser();
  const now = new Date();
  await prisma.inboxItemState.upsert({
    where: { userId_itemKey: { userId: user.id, itemKey } },
    create: { userId: user.id, itemKey, readAt: now },
    update: { readAt: now },
  });
}

/**
 * Tick off a reminder (contracts, probation). Approvals cannot be ticked
 * off: they leave "To do" only when someone acts on them.
 */
export async function setInboxItemDone(itemKey: string, done: boolean): Promise<InboxFormState> {
  if (!ITEM_KEY.test(itemKey)) return { status: "error", message: "Unknown item." };
  const user = await requireCurrentUser();
  const inbox = await getInbox();
  const item = inbox.items.find((i) => i.key === itemKey);
  if (!item || !item.canMarkDone) return { status: "error", message: "Only reminders can be marked done." };
  const now = new Date();
  await prisma.inboxItemState.upsert({
    where: { userId_itemKey: { userId: user.id, itemKey } },
    create: { userId: user.id, itemKey, readAt: now, doneAt: done ? now : null },
    update: { doneAt: done ? now : null, readAt: now },
  });
  revalidatePath("/notifications");
  return { status: "success", message: done ? "Marked done." : "Moved back to To do." };
}

export async function saveNotificationPreferences(
  _prev: InboxFormState,
  formData: FormData,
): Promise<InboxFormState> {
  const user = await requireCurrentUser();
  const preferences = preferencesFromForm(formData);
  const digestEnabled = formData.get("digestEnabled") === "on";
  await prisma.userNotificationPreference.upsert({
    where: { userId: user.id },
    create: { userId: user.id, preferences, digestEnabled },
    update: { preferences, digestEnabled },
  });
  revalidatePath("/notifications/preferences");
  return { status: "success", message: "Notification preferences saved." };
}

/**
 * Organisation switch for the daily digest email (off until switched on).
 * Inserts the setting row the first time; later changes update only this
 * row, which this feature owns.
 */
export async function saveDigestSetting(
  _prev: InboxFormState,
  formData: FormData,
): Promise<InboxFormState> {
  const actor = await requireActor("administration.manage_domain_setting", "administration.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();
  const enabled = formData.get("enabled") === "on";
  const hourRaw = Number(formData.get("hourLocal"));
  const hourLocal = Number.isInteger(hourRaw) && hourRaw >= 0 && hourRaw <= 23 ? hourRaw : 7;
  const value = { enabled, hourLocal };

  await prisma.$transaction(async (tx) => {
    const before = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: user.organizationId, settingCode: DIGEST_SETTING_CODE } },
    });
    if (before) {
      await tx.domainSetting.update({ where: { id: before.id }, data: { value } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: user.organizationId,
          settingCode: DIGEST_SETTING_CODE,
          moduleKey: "notifications",
          name: "Daily inbox digest",
          description: "Daily email summarising each opted-in person's inbox. Off by default.",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...(await getAuditRequestMetadata()),
      userId: user.id,
      organizationId: user.organizationId,
      moduleKey: "notifications",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: DIGEST_SETTING_CODE,
      description: `Daily inbox digest ${enabled ? `on at ${hourLocal}:00` : "off"}`,
      oldValues: before ? (before.value as object) : null,
      newValues: value,
    });
  });
  revalidatePath("/notifications/preferences");
  revalidatePath("/administration/notifications/email/digest");
  return { status: "success", message: enabled ? `Daily digest on (${hourLocal}:00).` : "Daily digest off." };
}
