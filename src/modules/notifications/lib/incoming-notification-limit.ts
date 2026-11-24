import type { AppNotification } from "@/src/types/notifications";

const MAX_VISIBLE_INCOMING = 2;

export function incomingNotificationsToAnnounce(
  incoming: AppNotification[],
): AppNotification[] {
  return incoming.slice(0, MAX_VISIBLE_INCOMING);
}
