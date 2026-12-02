/**
 * The Notifications page (pure, client-safe): two tabs on one page.
 *   * To do — what used to be /inbox: approvals, probation, pay runs… with
 *     its own views (To do · Waiting on others · Done), the detail pane and
 *     Approve / Reject / Return.
 *   * Notifications — the notification list (filters, Needs you, archive).
 * The To do tab is the default; the bell's "View all" opens Notifications.
 */
export const NOTIFICATIONS_PATH = "/notifications";

export type NotificationsView = "todo" | "notifications";

export const NOTIFICATIONS_VIEWS: { id: NotificationsView; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "notifications", label: "Notifications" },
];

export function parseNotificationsView(value: string | null | undefined): NotificationsView {
  return value === "notifications" ? "notifications" : "todo";
}

/** Query keys that belong to the To do tab (the old /inbox page). */
const TODO_KEYS = ["tab", "type", "item"] as const;

/**
 * Where an old /inbox link lands now: the To do tab with the same view and
 * the same open item. /inbox/preferences moved under /notifications.
 */
export function legacyInboxTarget(pathname: string, params: URLSearchParams): string | null {
  if (pathname === "/inbox/preferences") return `${NOTIFICATIONS_PATH}/preferences`;
  if (pathname !== "/inbox" && pathname !== "/inbox/") return null;
  const q = new URLSearchParams();
  for (const key of TODO_KEYS) {
    const value = params.get(key);
    if (value) q.set(key, value);
  }
  const s = q.toString();
  return s ? `${NOTIFICATIONS_PATH}?${s}` : NOTIFICATIONS_PATH;
}

/**
 * The one count on the bell: unread notifications plus To do items not
 * already announced by one of those notifications (a leave approval brings
 * both an item and a notification with the same link — count it once).
 */
export function bellTotal(input: {
  unreadNotifications: number;
  unreadNotificationUrls: ReadonlyArray<string | null>;
  todo: ReadonlyArray<{ href: string }>;
}): number {
  const announced = new Set(input.unreadNotificationUrls.filter((u): u is string => Boolean(u)).map(pathOnly));
  const extra = input.todo.filter((item) => !announced.has(pathOnly(item.href))).length;
  return input.unreadNotifications + extra;
}

function pathOnly(href: string): string {
  const cut = href.search(/[?#]/);
  const path = cut >= 0 ? href.slice(0, cut) : href;
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
