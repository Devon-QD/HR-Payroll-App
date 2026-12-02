/**
 * "No pop-up while the chat is open." A new message or desk reply for the
 * conversation or request the person has open on screen is shown in the
 * chat itself: no toast, no bump on the bell. The notification is still
 * created (by the server, as always) and is marked read, so the history
 * stays consistent. Anywhere else — another page, another conversation, the
 * tab hidden — the pop-up, the bell and the sidebar counts work as before.
 *
 * Pure rules, shared by the bell provider and its tests.
 */

/** Chat pages that can be "open": a conversation or a request. */
const CHAT_PATH = /^\/messages\/(?:r\/)?[^/?#]+$/;

/** Server and browser clocks differ a little; allow for it. */
export const OPEN_CHAT_CLOCK_SKEW_MS = 5_000;

/** The path part of a link (no query, hash or trailing slash). */
export function linkPath(href: string | null | undefined): string | null {
  if (!href) return null;
  let path = href;
  try {
    // Absolute links (emails) and relative ones alike.
    path = new URL(href, "http://x").pathname;
  } catch {
    return null;
  }
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** The open chat for a page path, or null (the list, /messages/r/new, other pages). */
export function openChatPath(pathname: string | null | undefined): string | null {
  const path = linkPath(pathname);
  if (!path || !CHAT_PATH.test(path) || path === "/messages/r/new" || path === "/messages/r") return null;
  return path;
}

export type OpenChatState = {
  /** The current page path. */
  pathname: string | null;
  /** The tab is visible right now. */
  visible: boolean;
  /**
   * When (browser ms) this chat has been open on a visible tab since. Reset on
   * every navigation and each time the tab comes back; null while hidden.
   */
  openSince: number | null;
};

export type SuppressibleNotification = {
  read: boolean;
  href?: string | null;
  /** ISO time the server created it. */
  createdAt: string;
};

/**
 * True when this notification is about the chat the person is looking at,
 * and arrived while they were looking at it. Something that arrived before
 * they opened it, or while the tab was hidden, still pops up as before.
 */
export function suppressForOpenChat(notification: SuppressibleNotification, state: OpenChatState): boolean {
  if (notification.read || !state.visible || state.openSince === null) return false;
  const open = openChatPath(state.pathname);
  if (!open || linkPath(notification.href) !== open) return false;
  const created = Date.parse(notification.createdAt);
  if (Number.isNaN(created)) return false;
  return created >= state.openSince - OPEN_CHAT_CLOCK_SKEW_MS;
}

/** Split a bell payload: what to show, and what to mark read quietly. */
export function applyOpenChatSuppression<T extends SuppressibleNotification & { id: string }>(
  notifications: T[],
  unreadCount: number,
  state: OpenChatState,
): { notifications: T[]; unreadCount: number; suppressedIds: string[] } {
  const suppressedIds = notifications.filter((n) => suppressForOpenChat(n, state)).map((n) => n.id);
  if (suppressedIds.length === 0) return { notifications, unreadCount, suppressedIds };
  const quiet = new Set(suppressedIds);
  return {
    notifications: notifications.map((n) => (quiet.has(n.id) ? { ...n, read: true } : n)),
    unreadCount: Math.max(0, unreadCount - suppressedIds.length),
    suppressedIds,
  };
}
