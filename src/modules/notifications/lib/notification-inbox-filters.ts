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
  | { kind: "module"; moduleKey: string };

export type NotificationInboxSearchParams = {
  module?: string;
  unread?: string;
  /** Show only live Needs you (operational) attention. */
  needs?: string;
  /** Deep-link: mark this notification read when the inbox loads. */
  seen?: string;
};

export type ParsedNotificationInboxParams = {
  activeFilter: NotificationInboxFilter;
  moduleKey: string | undefined;
  unreadOnly: boolean;
  needsYouOnly: boolean;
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
  const unreadOnly =
    !needsYouOnly && (params.unread === "1" || params.unread === "true");
  const moduleKey = needsYouOnly
    ? undefined
    : normalizeNotificationModuleKey(params.module);
  const seenRaw = params.seen?.trim() ?? "";
  const seenNotificationId = seenRaw.length > 0 ? seenRaw : undefined;

  const activeFilter: NotificationInboxFilter = needsYouOnly
    ? { kind: "needs-you" }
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
    seenNotificationId,
  };
}

export function notificationInboxQueryOptions(
  parsed: Pick<ParsedNotificationInboxParams, "moduleKey" | "unreadOnly">,
): { moduleKey?: string; unreadOnly?: boolean } {
  return {
    ...(parsed.moduleKey ? { moduleKey: parsed.moduleKey } : {}),
    ...(parsed.unreadOnly ? { unreadOnly: true } : {}),
  };
}

export function notificationInboxFilterHref(
  filter: NotificationInboxFilter,
): string {
  if (filter.kind === "needs-you") {
    return `${NOTIFICATION_INBOX_PATH}?needs=1`;
  }
  if (filter.kind === "unread") {
    return `${NOTIFICATION_INBOX_PATH}?unread=1`;
  }
  if (filter.kind === "module") {
    return `${NOTIFICATION_INBOX_PATH}?module=${encodeURIComponent(filter.moduleKey)}`;
  }
  return NOTIFICATION_INBOX_PATH;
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
