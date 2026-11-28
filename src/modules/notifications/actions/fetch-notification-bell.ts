"use server";

import {
  getNotificationBellState,
  type NotificationBellState,
} from "@/src/modules/notifications/data/get-notification-bell-state";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

export type { NotificationBellState };

/** @deprecated Prefer GET /api/notifications/bell for client polling. */
export async function fetchNotificationBellState(
  limit = 8,
): Promise<NotificationBellState> {
  const check = await requireActor("notification.view_own");
  if (!check.ok) {
    return {
      unreadCount: 0,
      notifications: [],
      unreadActionUrls: [],
    };
  }

  return getNotificationBellState(limit);
}
