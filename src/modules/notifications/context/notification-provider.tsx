"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import {
  markAllNotificationsRead,
  markNotificationReadById,
  markNotificationsReadQuietly,
} from "@/src/modules/notifications/actions/manage-user-notifications";
import type { NotificationBellState } from "@/src/modules/notifications/data/get-notification-bell-state";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { incomingNotificationsToAnnounce } from "@/src/modules/notifications/lib/incoming-notification-limit";
import {
  applyOpenChatSuppression,
  type OpenChatState,
} from "@/src/modules/notifications/lib/open-chat-suppression";
import { showIncomingNotificationToast } from "@/src/modules/notifications/lib/show-incoming-notification-toast";
import type { AppNotification } from "@/src/types/notifications";

const POLL_INTERVAL_MS = 20_000;
const WAKE_REFRESH_DEDUPE_MS = 3_000;
const BELL_ENDPOINT = "/api/notifications/bell";

type NotificationContextValue = {
  notifications: AppNotification[];
  unreadCount: number;
  /** Unread notification action URLs for section badge aggregation. */
  unreadActionUrls: Array<string | null>;
  isLoading: boolean;
  refresh: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
};

type NotificationState = Pick<
  NotificationContextValue,
  "notifications" | "unreadCount" | "unreadActionUrls" | "isLoading"
>;
type NotificationActions = Pick<NotificationContextValue, "refresh" | "markAsRead" | "markAllAsRead">;

/**
 * The bell state lives in a small store, not in the context value. This
 * provider wraps every page: a context change while a streamed page is still
 * arriving makes React give up hydrating that page and render it again on
 * the client (for a moment the page exists twice). The context value never
 * changes; consumers subscribe to the store instead.
 */
type NotificationStore = {
  get: () => NotificationState;
  getInitial: () => NotificationState;
  set: (next: NotificationState) => void;
  subscribe: (listener: () => void) => () => void;
  setActions: (next: NotificationActions) => void;
  actions: NotificationActions;
};

function createNotificationStore(initial: NotificationState, initialActions: NotificationActions): NotificationStore {
  let state = initial;
  let latest = initialActions;
  const actions: NotificationActions = {
    refresh: () => latest.refresh(),
    markAsRead: (id) => latest.markAsRead(id),
    markAllAsRead: () => latest.markAllAsRead(),
  };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    getInitial: () => initial,
    set: (next) => {
      if (
        next.notifications === state.notifications &&
        next.unreadCount === state.unreadCount &&
        next.unreadActionUrls === state.unreadActionUrls &&
        next.isLoading === state.isLoading
      ) {
        return;
      }
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setActions: (next) => {
      latest = next;
    },
    actions,
  };
}

const NotificationContext = React.createContext<NotificationStore | null>(null);

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") {
    return true;
  }

  return error instanceof Error && error.name === "AbortError";
}

/** Transient fetch failures (server restart, HMR, offline) — not actionable. */
function isTransientNetworkError(error: unknown): boolean {
  if (!(error instanceof TypeError)) {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("network request failed")
  );
}

/** A signed-out bell is expected once a session expires, so it is not an error. */
type BellFetchResult =
  | { kind: "state"; state: NotificationBellState }
  | { kind: "signedOut" }
  | { kind: "unavailable" };

async function fetchBellState(): Promise<BellFetchResult> {
  let response: Response;
  try {
    response = await fetch(BELL_ENDPOINT, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      // Without this, an auth redirect to /login is followed transparently and
      // arrives as a 200 HTML page that reads as corrupt JSON.
      redirect: "manual",
    });
  } catch (error) {
    if (isAbortError(error) || isTransientNetworkError(error)) {
      return { kind: "unavailable" };
    }
    throw error;
  }

  const wasRedirected =
    response.type === "opaqueredirect" ||
    response.redirected ||
    (response.status >= 300 && response.status < 400);

  if (
    wasRedirected ||
    response.status === 401 ||
    response.status === 403
  ) {
    return { kind: "signedOut" };
  }

  if (!response.ok) {
    throw new Error(`Notification bell request failed (${response.status})`);
  }

  // Prefer text → JSON.parse so empty bodies and HTML error pages produce a
  // clear error. Safari surfaces bad JSON as
  // "The string did not match the expected pattern."
  const text = await response.text();
  if (!text.trim()) {
    throw new Error("Notification bell response was empty");
  }

  try {
    return { kind: "state", state: JSON.parse(text) as NotificationBellState };
  } catch {
    throw new Error(
      `Notification bell response was not JSON (${text.slice(0, 80)})`,
    );
  }
}

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [notifications, setNotifications] = React.useState<AppNotification[]>(
    [],
  );
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [unreadActionUrls, setUnreadActionUrls] = React.useState<
    Array<string | null>
  >([]);
  const [isLoading, setIsLoading] = React.useState(Boolean(user));
  const refreshRequestId = React.useRef(0);
  /** Bumped on local mutations so in-flight refreshes cannot overwrite them. */
  const mutationEpoch = React.useRef(0);
  const hasLoadedOnce = React.useRef(false);
  const hasPrimedIncomingToasts = React.useRef(false);
  const seenNotificationIds = React.useRef(new Set<string>());
  const notificationsRef = React.useRef(notifications);
  /** Set when the server reports no session, to stop the poll from retrying. */
  const isSignedOut = React.useRef(false);
  /**
   * The chat on screen (see open-chat-suppression.ts): its new messages show
   * in the chat, not as a pop-up or on the bell.
   */
  const openChat = React.useRef<OpenChatState>({
    pathname: null,
    visible: false,
    openSince: null,
  });

  React.useEffect(() => {
    const visible = document.visibilityState === "visible";
    openChat.current = {
      pathname,
      visible,
      openSince: visible ? Date.now() : null,
    };
  }, [pathname]);

  React.useEffect(() => {
    const onVisibility = () => {
      const visible = document.visibilityState === "visible";
      openChat.current = {
        ...openChat.current,
        visible,
        openSince: visible ? Date.now() : null,
      };
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  React.useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  const clearBell = React.useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
    setUnreadActionUrls([]);
    setIsLoading(false);
  }, []);

  const refresh = React.useCallback(async () => {
    if (!user) {
      clearBell();
      hasLoadedOnce.current = false;
      hasPrimedIncomingToasts.current = false;
      seenNotificationIds.current = new Set();
      return;
    }

    if (isSignedOut.current) {
      return;
    }

    // Stale responses are dropped via requestId — avoid AbortController so
    // mid-body cancels do not surface as Safari JSON SyntaxErrors.
    const requestId = ++refreshRequestId.current;
    const epochAtStart = mutationEpoch.current;

    if (!hasLoadedOnce.current) {
      setIsLoading(true);
    }

    try {
      const result = await fetchBellState();

      if (requestId !== refreshRequestId.current) {
        return;
      }

      if (result.kind === "unavailable") {
        // Keep last known bell state; the next poll/focus will retry.
        return;
      }

      if (result.kind === "signedOut") {
        isSignedOut.current = true;
        clearBell();
        return;
      }

      // A mark-read happened while this request was in flight — keep optimistic UI.
      if (epochAtStart !== mutationEpoch.current) {
        return;
      }

      const { state } = result;
      // New messages for the chat on screen: shown there, so marked read
      // quietly (no pop-up, no bump on the bell). The rows stay as history.
      const quiet = applyOpenChatSuppression(
        state.notifications,
        state.unreadCount,
        openChat.current,
      );
      for (const id of quiet.suppressedIds) {
        seenNotificationIds.current.add(id);
      }
      if (quiet.suppressedIds.length > 0) {
        void markNotificationsReadQuietly(quiet.suppressedIds).catch(() => {});
      }
      const quietHrefs = quiet.notifications
        .filter((n) => quiet.suppressedIds.includes(n.id))
        .map((n) => n.href ?? null);
      let actionUrls = Array.isArray(state.unreadActionUrls)
        ? state.unreadActionUrls
        : [];
      for (const href of quietHrefs) {
        const index = actionUrls.indexOf(href);
        if (index >= 0) {
          actionUrls = [...actionUrls.slice(0, index), ...actionUrls.slice(index + 1)];
        }
      }
      setNotifications(quiet.notifications);
      setUnreadCount(quiet.unreadCount);
      setUnreadActionUrls(actionUrls);
      hasLoadedOnce.current = true;
    } catch (error) {
      if (isAbortError(error) || isTransientNetworkError(error)) {
        return;
      }
      console.error("Failed to refresh notifications:", error);
    } finally {
      if (requestId === refreshRequestId.current) {
        setIsLoading(false);
      }
    }
  }, [clearBell, user]);

  React.useEffect(() => {
    // A rendered document means the session passed the proxy, so allow polling
    // again after a previous refresh was rejected as signed out.
    isSignedOut.current = false;

    // Mount / auth change only — do not refetch on every client navigation.
    const timeoutId = window.setTimeout(() => {
      void refresh();
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [refresh]);

  React.useEffect(() => {
    if (!user) {
      return;
    }

    const intervalId = window.setInterval(() => {
      // Background tabs catch up on visibilitychange; skipping them keeps
      // server load proportional to people actually looking at the app.
      if (document.visibilityState === "hidden") {
        return;
      }
      void refresh();
    }, POLL_INTERVAL_MS);

    // Returning to a tab fires both `visibilitychange` and `focus`; collapse
    // them (and quick focus flips) into one request.
    let lastWakeRefresh = 0;
    const refreshOnWake = () => {
      const now = Date.now();
      if (now - lastWakeRefresh < WAKE_REFRESH_DEDUPE_MS) {
        return;
      }
      lastWakeRefresh = now;
      void refresh();
    };

    const onFocus = () => {
      refreshOnWake();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshOnWake();
      }
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh, user]);

  const markAsRead = React.useCallback(
    async (id: string) => {
      const target = notificationsRef.current.find(
        (notification) => notification.id === id,
      );

      if (!target || target.read) {
        return;
      }

      mutationEpoch.current += 1;
      // Keep the row as history; only flip unread → read.
      setNotifications((current) =>
        current.map((notification) =>
          notification.id === id
            ? { ...notification, read: true }
            : notification,
        ),
      );
      setUnreadCount((current) => Math.max(0, current - 1));
      if (target.href !== undefined) {
        setUnreadActionUrls((current) => {
          const index = current.findIndex((url) => url === target.href);
          if (index < 0) {
            return current;
          }
          return [...current.slice(0, index), ...current.slice(index + 1)];
        });
      }

      try {
        await markNotificationReadById(id);
      } catch (error) {
        console.error("Failed to mark notification read:", error);
        mutationEpoch.current += 1;
        void refresh();
      }
    },
    [refresh],
  );

  const markAllAsRead = React.useCallback(async () => {
    if (!notificationsRef.current.some((notification) => !notification.read)) {
      return;
    }

    mutationEpoch.current += 1;
    setNotifications((current) =>
      current.map((notification) =>
        notification.read ? notification : { ...notification, read: true },
      ),
    );
    setUnreadCount(0);
    setUnreadActionUrls([]);

    try {
      await markAllNotificationsRead();
    } catch (error) {
      console.error("Failed to mark all notifications read:", error);
      mutationEpoch.current += 1;
      void refresh();
    }
  }, [refresh]);

  React.useEffect(() => {
    if (!hasLoadedOnce.current) {
      return;
    }

    if (!hasPrimedIncomingToasts.current) {
      seenNotificationIds.current = new Set(
        notifications.map((notification) => notification.id),
      );
      hasPrimedIncomingToasts.current = true;
      return;
    }

    const incoming = notifications.filter(
      (notification) =>
        !notification.read && !seenNotificationIds.current.has(notification.id),
    );

    for (const notification of notifications) {
      seenNotificationIds.current.add(notification.id);
    }

    if (
      incoming.length === 0 ||
      document.visibilityState !== "visible" ||
      pathname.startsWith("/notifications")
    ) {
      return;
    }

    for (const notification of incomingNotificationsToAnnounce(incoming)) {
      showIncomingNotificationToast(notification, {
        onOpen: () => {
          void markAsRead(notification.id);
        },
      });
    }
  }, [markAsRead, notifications, pathname]);

  const [store] = React.useState(() =>
    createNotificationStore(
      { notifications, unreadCount, unreadActionUrls, isLoading },
      // Replaced by the layout effect below before anything can call them.
      { refresh: async () => {}, markAsRead: async () => {}, markAllAsRead: async () => {} },
    ),
  );
  // The store's actions are stable and always call the latest callbacks.
  React.useLayoutEffect(() => {
    store.setActions({ refresh, markAsRead, markAllAsRead });
  }, [store, refresh, markAsRead, markAllAsRead]);

  React.useLayoutEffect(() => {
    store.set({ notifications, unreadCount, unreadActionUrls, isLoading });
  }, [store, notifications, unreadCount, unreadActionUrls, isLoading]);

  return (
    <NotificationContext.Provider value={store}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const store = React.useContext(NotificationContext);
  if (!store) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider.",
    );
  }
  const state = React.useSyncExternalStore(store.subscribe, store.get, store.getInitial);
  return React.useMemo(() => ({ ...state, ...store.actions }), [state, store]);
}
