"use client";

import { createContext, useContext, useEffect, useRef } from "react";

/**
 * Live updates for Messages: ONE poller for the whole page (list + the open
 * conversation or request). It asks /api/messages/version — two opaque
 * hashes, no text — every 2.5 s while the tab is visible, every 5 s after a
 * quiet minute, and not at all while hidden (checking at once on return).
 * Only when a hash changes does anything fetch real data.
 */
export const LIVE_FAST_MS = 2_500;
export const LIVE_SLOW_MS = 5_000;
export const LIVE_QUIET_MS = 60_000;

export type LiveChange = { list: boolean; item: boolean; gone: boolean };

export type OpenItem = { kind: "conversation" | "request"; id: string } | null;

/** /messages/<id> = a conversation; /messages/r/<id> = a request; else nothing open. */
export function openItemFromPath(pathname: string): OpenItem {
  const request = pathname.match(/^\/messages\/r\/([^/]+)$/);
  if (request) return request[1] === "new" ? null : { kind: "request", id: decodeURIComponent(request[1]!) };
  const conversation = pathname.match(/^\/messages\/([^/]+)$/);
  if (conversation && conversation[1] !== "r") return { kind: "conversation", id: decodeURIComponent(conversation[1]!) };
  return null;
}

export function versionUrl(item: OpenItem): string {
  if (!item) return "/api/messages/version";
  return `/api/messages/version?${item.kind}=${encodeURIComponent(item.id)}`;
}

/** The next wait: fast while things are moving, slower after a quiet minute. */
export function nextDelay(sinceLastChangeMs: number): number {
  return sinceLastChangeMs > LIVE_QUIET_MS ? LIVE_SLOW_MS : LIVE_FAST_MS;
}

export function useLiveVersion(item: OpenItem, onChange: (changed: LiveChange) => void) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);
  const url = versionUrl(item);
  // The list marker survives opening another item: a change made while
  // navigating (deleting the open conversation, say) is still noticed.
  const lastList = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let lastItem: string | null | undefined;
    let lastChangeAt = Date.now();

    const schedule = () => {
      window.clearTimeout(timer);
      if (cancelled || document.visibilityState !== "visible") return;
      timer = window.setTimeout(tick, nextDelay(Date.now() - lastChangeAt));
    };
    const tick = async () => {
      try {
        const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
        const data = (await response.json().catch(() => null)) as { list: string; item: string | null } | null;
        if (cancelled) return;
        if (response.status === 404) {
          callback.current({ list: true, item: false, gone: true });
          return;
        }
        if (response.ok && data) {
          const list = lastList.current !== null && data.list !== lastList.current;
          // First answer for this item: refresh it once anyway — something
          // may have arrived between the page's render and this baseline.
          const changedItem = lastItem === undefined ? data.item !== null : data.item !== lastItem;
          if (list || changedItem) {
            lastChangeAt = Date.now();
            callback.current({ list, item: changedItem, gone: false });
          }
          lastList.current = data.list;
          lastItem = data.item;
        }
      } catch {
        // Offline for a moment: try again on the next tick.
      }
      schedule();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        lastChangeAt = Date.now();
        void tick();
      } else {
        window.clearTimeout(timer);
      }
    };
    void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [url]);
}

type LiveContextValue = {
  /** Re-fetch the list now (after an action in the open pane). */
  refreshList: () => Promise<void>;
  /** Called when the open item's hash changes. Returns an unsubscribe. */
  subscribe: (listener: () => void) => () => void;
  /** Archived rows, as "d:<id>" / "r:<id>". */
  archived: ReadonlySet<string>;
};

export const LiveContext = createContext<LiveContextValue>({
  refreshList: async () => {},
  subscribe: () => () => {},
  archived: new Set(),
});

export function useMessagesLive() {
  return useContext(LiveContext);
}

/** Run `onChange` whenever the open conversation or request changes elsewhere. */
export function useLiveItem(onChange: () => void) {
  const { subscribe } = useMessagesLive();
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);
  useEffect(() => subscribe(() => callback.current()), [subscribe]);
}
