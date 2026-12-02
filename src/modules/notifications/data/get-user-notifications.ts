import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { archivedAtMap } from "@/src/modules/communication/archive/archive-service";

export type UserNotificationRecord = {
  recipientId: string;
  notificationId: string;
  title: string;
  message: string;
  severity: string;
  moduleKey: string;
  actionUrl: string | null;
  relatedType: string | null;
  relatedId: string | null;
  status: string;
  readAt: string | null;
  createdAt: string;
  expiresAt: string | null;
};

export type UserNotificationInbox = {
  user: {
    id: string;
    name: string;
    email: string;
  };
  unreadCount: number;
  /** Read (non-dismissed) items — drives Clear history even when filtered. */
  readCount: number;
  /** Archived by this person (shown only under Archived). */
  archivedCount: number;
  /** Distinct module keys still in the user's inbox (non-dismissed). */
  modules: string[];
  notifications: UserNotificationRecord[];
};

function unreadRecipientWhere(userId: string) {
  return {
    userId,
    status: "UNREAD" as const,
    notification: {
      OR: [
        {
          expiresAt: null,
        },
        {
          expiresAt: {
            gt: new Date(),
          },
        },
      ],
    },
  };
}

export async function getUnreadNotificationCount(): Promise<number> {
  const user = await getCurrentUser();

  if (!user) {
    return 0;
  }

  return prisma.notificationRecipient.count({
    where: unreadRecipientWhere(user.id),
  });
}

/** Lightweight unread action URLs for section badge aggregation (no message bodies). */
export async function getUnreadNotificationActionUrls(): Promise<
  Array<string | null>
> {
  const user = await getCurrentUser();

  if (!user) {
    return [];
  }

  const recipients = await prisma.notificationRecipient.findMany({
    where: unreadRecipientWhere(user.id),
    select: {
      notification: {
        select: {
          actionUrl: true,
        },
      },
    },
  });

  return recipients.map((recipient) => recipient.notification.actionUrl);
}

export async function getUserNotifications(
  limit = 250,
  options?: { unreadOnly?: boolean; moduleKey?: string; archivedOnly?: boolean },
): Promise<UserNotificationInbox | null> {
  const user = await getCurrentUser();

  if (!user) {
    return null;
  }

  // Archived notifications live under Archived only (per person).
  const archivedIds = [...(await archivedAtMap(user.id, "NOTIFICATION")).keys()];
  const archiveFilter = options?.archivedOnly
    ? { notificationId: { in: archivedIds } }
    : archivedIds.length > 0
      ? { notificationId: { notIn: archivedIds } }
      : {};

  const recipients = await prisma.notificationRecipient.findMany({
    where: {
      userId: user.id,
      status: { not: "DISMISSED" },
      ...archiveFilter,
      ...(options?.unreadOnly ? { status: "UNREAD" as const } : {}),
      ...(options?.moduleKey
        ? { notification: { moduleKey: options.moduleKey } }
        : {}),
    },
    orderBy: {
      notification: {
        createdAt: "desc",
      },
    },
    take: Math.max(1, Math.min(limit, 500)),
    select: {
      notificationId: true,
      status: true,
      readAt: true,
      notification: {
        select: {
          id: true,
          title: true,
          message: true,
          severity: true,
          moduleKey: true,
          actionUrl: true,
          relatedType: true,
          relatedId: true,
          createdAt: true,
          expiresAt: true,
        },
      },
    },
  });

  const notifications: UserNotificationRecord[] = recipients.map(
    (recipient) => ({
      // markNotificationRead expects notificationId in the recipientId field
      recipientId: recipient.notificationId,
      notificationId: recipient.notification.id,
      title: recipient.notification.title,
      message: recipient.notification.message,
      severity: recipient.notification.severity,
      moduleKey: recipient.notification.moduleKey,
      actionUrl: recipient.notification.actionUrl,
      relatedType: recipient.notification.relatedType,
      relatedId: recipient.notification.relatedId,
      status: recipient.status,
      readAt: recipient.readAt?.toISOString() ?? null,
      createdAt: recipient.notification.createdAt.toISOString(),
      expiresAt: recipient.notification.expiresAt?.toISOString() ?? null,
    }),
  );

  const [unreadCount, readCount, moduleRows] = await Promise.all([
    prisma.notificationRecipient.count({
      where: unreadRecipientWhere(user.id),
    }),
    prisma.notificationRecipient.count({
      where: {
        userId: user.id,
        status: "READ",
        ...(archivedIds.length > 0 ? { notificationId: { notIn: archivedIds } } : {}),
      },
    }),
    prisma.notificationRecipient.findMany({
      where: {
        userId: user.id,
        status: { not: "DISMISSED" },
      },
      select: {
        notification: {
          select: {
            moduleKey: true,
          },
        },
      },
      take: 500,
    }),
  ]);

  const modules = [
    ...new Set(
      moduleRows
        .map((row) => row.notification.moduleKey.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));

  return {
    user: {
      id: user.id,
      name: `${user.firstName} ${user.lastName}`,
      email: user.email,
    },
    unreadCount,
    readCount,
    archivedCount: archivedIds.length,
    modules,
    notifications,
  };
}
