"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { fetchInboxBadge } from "@/src/modules/communication/inbox/actions/inbox-actions";

const POLL_MS = 60_000;

/**
 * Unread "To do" count for the sidebar Inbox item. Polls every minute while
 * the tab is visible, and again after each navigation (real-time push is a
 * later step; polling is enough for this size of organisation).
 */
export function useInboxBadge(): number {
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      fetchInboxBadge()
        .then((result) => {
          if (!cancelled && result) setUnread(result.unread);
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    const onChanged = () => load();
    const onCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      if (typeof count === "number") setUnread(count);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("inbox:changed", onChanged);
    window.addEventListener("inbox:count", onCount);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("inbox:changed", onChanged);
      window.removeEventListener("inbox:count", onCount);
    };
  }, [pathname]);

  return unread;
}

/** Ask the sidebar badge to refresh now (after reading or acting on an item). */
export function notifyInboxChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("inbox:changed"));
}
