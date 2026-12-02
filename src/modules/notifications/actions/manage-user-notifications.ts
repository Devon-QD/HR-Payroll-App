"use server";

import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { archiveFor, unarchiveFor } from "@/src/modules/communication/archive/archive-service";
import { bulkSummary, cleanIds } from "@/src/modules/communication/archive/archive-rules";

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

async function requireNotificationActorUserId(): Promise<string | null> {
  const check = await requireActor("notification.view_own");
  if (!check.ok) {
    return null;
  }
  return check.actor.userId;
}

function safeInternalUrl(value: string): string | null {
  return safeRedirectPath(value, "") || null;
}

export async function markNotificationRead(formData: FormData): Promise<void> {
  const notificationId = textValue(formData, "recipientId");

  const requestedUrl = textValue(formData, "actionUrl");

  const userId = await requireNotificationActorUserId();

  if (!userId || !notificationId) {
    return;
  }

  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      notificationId,
      status: { not: "DISMISSED" },
    },
    data: {
      status: "READ",
      readAt: new Date(),
    },
  });

  revalidatePath("/notifications");
  revalidatePath("/", "layout");

  const actionUrl = safeInternalUrl(requestedUrl);

  if (actionUrl) {
    redirect(actionUrl);
  }
}

export async function markNotificationUnread(
  formData: FormData,
): Promise<void> {
  const notificationId = textValue(formData, "recipientId");

  const userId = await requireNotificationActorUserId();

  if (!userId || !notificationId) {
    return;
  }

  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      notificationId,
      status: "READ",
    },
    data: {
      status: "UNREAD",
      readAt: null,
    },
  });

  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

export async function markAllNotificationsRead(): Promise<void> {
  const userId = await requireNotificationActorUserId();

  if (!userId) {
    return;
  }

  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      status: "UNREAD",
    },
    data: {
      status: "READ",
      readAt: new Date(),
    },
  });

  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

/** Hide one notification from the current user's inbox (keeps audit trail on the notification row). */
export async function dismissNotification(formData: FormData): Promise<void> {
  const notificationId = textValue(formData, "recipientId");
  const userId = await requireNotificationActorUserId();

  if (!userId || !notificationId) {
    return;
  }

  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      notificationId,
      status: { not: "DISMISSED" },
    },
    data: {
      status: "DISMISSED",
      dismissedAt: new Date(),
      readAt: new Date(),
    },
  });

  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

/** Clear past (read) notifications from the current user's inbox. */
export async function clearReadNotifications(): Promise<void> {
  const userId = await requireNotificationActorUserId();

  if (!userId) {
    return;
  }

  // Archived ones are kept: the person filed them on purpose.
  const archivedIds = await prisma.userArchive.findMany({
    where: { userId, kind: "NOTIFICATION" },
    select: { itemId: true },
  });
  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      status: "READ",
      ...(archivedIds.length > 0
        ? { notificationId: { notIn: archivedIds.map((a) => a.itemId) } }
        : {}),
    },
    data: {
      status: "DISMISSED",
      dismissedAt: new Date(),
    },
  });

  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

export async function markNotificationReadById(
  notificationId: string,
): Promise<void> {
  const userId = await requireNotificationActorUserId();
  const id = notificationId.trim();

  if (!userId || !id) {
    return;
  }

  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      notificationId: id,
      status: { not: "DISMISSED" },
    },
    data: {
      status: "READ",
      readAt: new Date(),
    },
  });

  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

export type NotificationBulkResult = {
  status: "success" | "error";
  message: string;
  done: number;
};

/** My notifications among these ids (never dismissed ones). */
async function ownNotificationIds(userId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.notificationRecipient.findMany({
    where: { userId, notificationId: { in: ids }, status: { not: "DISMISSED" } },
    select: { notificationId: true },
  });
  return rows.map((r) => r.notificationId);
}

/**
 * Archive or unarchive notifications for me: archived ones are read and
 * kept under Archived. The notification itself is untouched.
 */
export async function setNotificationsArchived(
  rawIds: unknown,
  archived: boolean,
): Promise<NotificationBulkResult> {
  const userId = await requireNotificationActorUserId();
  if (!userId) {
    return { status: "error", message: "Please sign in again.", done: 0 };
  }
  const ids = cleanIds(rawIds);
  let count: number;
  if (archived) {
    const mine = await ownNotificationIds(userId, ids);
    await prisma.notificationRecipient.updateMany({
      where: { userId, notificationId: { in: mine }, status: "UNREAD" },
      data: { status: "READ", readAt: new Date() },
    });
    count = await archiveFor(userId, "NOTIFICATION", mine);
  } else {
    count = await unarchiveFor(userId, "NOTIFICATION", ids);
  }
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: bulkSummary(archived ? "archived" : "moved back", count),
    done: count,
  };
}

/** Delete notifications from my list (as Dismiss: the notification row stays for the audit trail). */
export async function deleteNotifications(
  rawIds: unknown,
): Promise<NotificationBulkResult> {
  const userId = await requireNotificationActorUserId();
  if (!userId) {
    return { status: "error", message: "Please sign in again.", done: 0 };
  }
  const ids = cleanIds(rawIds);
  const now = new Date();
  const result = await prisma.notificationRecipient.updateMany({
    where: { userId, notificationId: { in: ids }, status: { not: "DISMISSED" } },
    data: { status: "DISMISSED", dismissedAt: now, readAt: now },
  });
  await unarchiveFor(userId, "NOTIFICATION", ids);
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: bulkSummary("deleted", result.count),
    done: result.count,
  };
}

/**
 * Mark notifications read without re-rendering the page: used for messages
 * that arrived in the chat the person has open (no pop-up, no bell). The
 * open chat already shows them; a page refresh here could replace the live
 * chat with an older server copy.
 */
export async function markNotificationsReadQuietly(
  rawIds: unknown,
): Promise<void> {
  const userId = await requireNotificationActorUserId();
  const ids = cleanIds(rawIds, 50);
  if (!userId || ids.length === 0) {
    return;
  }
  await prisma.notificationRecipient.updateMany({
    where: { userId, notificationId: { in: ids }, status: "UNREAD" },
    data: { status: "READ", readAt: new Date() },
  });
}
