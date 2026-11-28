"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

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
  if (!value.startsWith("/")) {
    return null;
  }

  if (value.startsWith("//")) {
    return null;
  }

  return value;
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

  await prisma.notificationRecipient.updateMany({
    where: {
      userId,
      status: "READ",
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
