/**
 * Shared inbox filter contract + search-param parsing.
 * Page chrome builds chips; this owns query → filter / loader options.
 *
 * `/notifications` is the Action inbox: Needs you (operational) + alerts.
 */

export const NOTIFICATION_INBOX_PATH = "/notifications";

export type NotificationInboxFilter =
  | { kind: "all" }
  | { kind: "needs-you" }
  | { kind: "unread" }
  | { kind: "archived" }
  | { kind: "module"; moduleKey: string };

export type NotificationInboxSearchParams = {
  module?: string;
  unread?: string;
  /** Show only live Needs you (operational) attention. */
  needs?: string;
  /** Deep-link: mark this notification read when the inbox loads. */
  seen?: string;
  /** Archived notifications only. */
  archived?: string;
};

export type ParsedNotificationInboxParams = {
  activeFilter: NotificationInboxFilter;
  moduleKey: string | undefined;
  unreadOnly: boolean;
  needsYouOnly: boolean;
  archivedOnly: boolean;
  seenNotificationId: string | undefined;
};

/** Loose module key validation (matches page loader expectations). */
export function normalizeNotificationModuleKey(
  value: string | undefined,
): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  if (!trimmed || !/^[a-z][a-z0-9_-]{0,31}$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function parseNotificationInboxSearchParams(
  params: NotificationInboxSearchParams,
): ParsedNotificationInboxParams {
  const needsYouOnly = params.needs === "1" || params.needs === "true";
  const archivedOnly =
    !needsYouOnly && (params.archived === "1" || params.archived === "true");
  const unreadOnly =
    !needsYouOnly &&
    !archivedOnly &&
    (params.unread === "1" || params.unread === "true");
  const moduleKey = needsYouOnly || archivedOnly
    ? undefined
    : normalizeNotificationModuleKey(params.module);
  const seenRaw = params.seen?.trim() ?? "";
  const seenNotificationId = seenRaw.length > 0 ? seenRaw : undefined;

  const activeFilter: NotificationInboxFilter = needsYouOnly
    ? { kind: "needs-you" }
    : archivedOnly
      ? { kind: "archived" }
      : unreadOnly
      ? { kind: "unread" }
      : moduleKey
        ? { kind: "module", moduleKey }
        : { kind: "all" };

  return {
    activeFilter,
    moduleKey: unreadOnly || needsYouOnly ? undefined : moduleKey,
    unreadOnly,
    needsYouOnly,
    archivedOnly,
    seenNotificationId,
  };
}

export function notificationInboxQueryOptions(
  parsed: Pick<ParsedNotificationInboxParams, "moduleKey" | "unreadOnly"> &
    Partial<Pick<ParsedNotificationInboxParams, "archivedOnly">>,
): { moduleKey?: string; unreadOnly?: boolean; archivedOnly?: boolean } {
  return {
    ...(parsed.moduleKey ? { moduleKey: parsed.moduleKey } : {}),
    ...(parsed.unreadOnly ? { unreadOnly: true } : {}),
    ...(parsed.archivedOnly ? { archivedOnly: true } : {}),
  };
}

/** The Notifications tab of /notifications (To do is the page's default tab). */
const NOTIFICATIONS_TAB = `${NOTIFICATION_INBOX_PATH}?view=notifications`;

export function notificationInboxFilterHref(
  filter: NotificationInboxFilter,
): string {
  if (filter.kind === "needs-you") {
    return `${NOTIFICATIONS_TAB}&needs=1`;
  }
  if (filter.kind === "unread") {
    return `${NOTIFICATIONS_TAB}&unread=1`;
  }
  if (filter.kind === "archived") {
    return `${NOTIFICATIONS_TAB}&archived=1`;
  }
  if (filter.kind === "module") {
    return `${NOTIFICATIONS_TAB}&module=${encodeURIComponent(filter.moduleKey)}`;
  }
  return NOTIFICATIONS_TAB;
}

/** Deep-link into the inbox and mark a notification seen on load. */
export function notificationInboxSeenHref(
  notificationId: string,
  filter?: NotificationInboxFilter,
): string {
  const base = filter
    ? notificationInboxFilterHref(filter)
    : NOTIFICATION_INBOX_PATH;
  const join = base.includes("?") ? "&" : "?";
  return `${base}${join}seen=${encodeURIComponent(notificationId)}`;
}
