import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { archivedAtMap } from "@/src/modules/communication/archive/archive-service";
import { goneNotificationIds } from "@/src/modules/notifications/data/gone-notifications";
import type {
  AppNotification,
  NotificationModuleSource,
} from "@/src/types/notifications";
import type { Severity } from "@/src/types/severity";

function mapSeverity(severity: string): Severity {
  switch (severity) {
    case "SUCCESS":
      return "success";
    case "WARNING":
      return "warning";
    case "ERROR":
      return "error";
    case "CRITICAL":
      return "critical";
    default:
      return "information";
  }
}

function mapModuleSource(moduleKey: string): NotificationModuleSource {
  const key = moduleKey.toLowerCase();

  switch (key) {
    case "core":
    case "hr":
    case "payroll":
    case "admin":
    case "notifications":
    case "audit":
      return key;
    default:
      return "notifications";
  }
}

export type NotificationBellState = {
  unreadCount: number;
  notifications: AppNotification[];
  /** Unread action URLs (capped) for People-section badge aggregation. */
  unreadActionUrls: Array<string | null>;
};

const ACTION_URL_CAP = 40;

/**
 * Shared bell payload for the API route (polling) and any server callers.
 * Includes recent read items so payroll approval history stays browsable
 * after actions complete.
 */
export async function getNotificationBellState(
  limit = 15,
): Promise<NotificationBellState> {
  const user = await getCurrentUser();

  if (!user) {
    return {
      unreadCount: 0,
      notifications: [],
      unreadActionUrls: [],
    };
  }

  const now = new Date();
  const notExpired = {
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
  // Notifications about something deleted or no longer there are not shown
  // or counted (nothing is removed from the database).
  const [gone, archivedMap] = await Promise.all([
    goneNotificationIds(user.id),
    archivedAtMap(user.id, "NOTIFICATION"),
  ]);
  const notGone = gone.length > 0 ? { notificationId: { notIn: gone } } : {};
  const unreadWhere = {
    userId: user.id,
    status: "UNREAD" as const,
    notification: notExpired,
    ...notGone,
  };

  const inboxLimit = Math.max(1, Math.min(limit, 50));
  // Archived ones are read and filed away: not in the bell's list.
  const archivedIds = [...archivedMap.keys()];
  const hiddenFromList = [...archivedIds, ...gone];

  const [unreadCount, recipients] = await Promise.all([
    prisma.notificationRecipient.count({ where: unreadWhere }),
    prisma.notificationRecipient.findMany({
      where: {
        userId: user.id,
        status: { not: "DISMISSED" },
        notification: notExpired,
        ...(hiddenFromList.length > 0 ? { notificationId: { notIn: hiddenFromList } } : {}),
      },
      orderBy: { notification: { createdAt: "desc" } },
      take: inboxLimit,
      select: {
        status: true,
        notification: {
          select: {
            id: true,
            title: true,
            message: true,
            severity: true,
            moduleKey: true,
            actionUrl: true,
            createdAt: true,
            expiresAt: true,
          },
        },
      },
    }),
  ]);

  const nowMs = now.getTime();
  const notifications: AppNotification[] = recipients
    .filter((recipient) => {
      if (!recipient.notification.expiresAt) {
        return true;
      }
      return recipient.notification.expiresAt.getTime() > nowMs;
    })
    .map((recipient) => ({
      id: recipient.notification.id,
      title: recipient.notification.title,
      message: recipient.notification.message,
      severity: mapSeverity(recipient.notification.severity),
      moduleSource: mapModuleSource(recipient.notification.moduleKey),
      createdAt: recipient.notification.createdAt.toISOString(),
      read: recipient.status !== "UNREAD",
      href: recipient.notification.actionUrl ?? undefined,
    }));

  // Prefer unread URLs already in the inbox window; only hit DB again when
  // unread spill past that window (People-section badge aggregation).
  const unreadActionUrlsFromInbox = recipients
    .filter((recipient) => recipient.status === "UNREAD")
    .map((recipient) => recipient.notification.actionUrl);
  const needsExtraUnreadUrls =
    unreadCount > unreadActionUrlsFromInbox.length &&
    unreadActionUrlsFromInbox.length < ACTION_URL_CAP;

  const unreadActionUrls = needsExtraUnreadUrls
    ? (
        await prisma.notificationRecipient.findMany({
          where: unreadWhere,
          orderBy: { notification: { createdAt: "desc" } },
          take: ACTION_URL_CAP,
          select: {
            notification: {
              select: {
                actionUrl: true,
              },
            },
          },
        })
      ).map((recipient) => recipient.notification.actionUrl)
    : unreadActionUrlsFromInbox.slice(0, ACTION_URL_CAP);

  return {
    unreadCount,
    notifications,
    unreadActionUrls,
  };
}
