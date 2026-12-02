"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import type { MessagesBadge } from "@/src/modules/communication/messages/lib/message-types";

const POLL_MS = 30_000;
const HIDDEN: MessagesBadge = { enabled: false, unread: 0 };

/**
 * Messages sidebar item: shown only when the server says Messages is on for
 * this person (404 = hidden), with the unread count (muted conversations
 * excluded). Polls every 30 s while the tab is visible and after each
 * navigation; the messages page pushes changes through "messages:changed".
 */
export function useMessagesBadge(): MessagesBadge {
  const pathname = usePathname();
  const [state, setState] = useState<MessagesBadge>(HIDDEN);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/messages/badge", { cache: "no-store", credentials: "same-origin" })
        .then(async (response) => {
          // Always read the body (a 404 too): an unread body keeps the
          // request open, so the page never goes network-idle.
          const body = (await response.json().catch(() => null)) as Partial<MessagesBadge> | null;
          if (cancelled) return;
          if (response.status === 404) return setState(HIDDEN);
          if (!response.ok || !body) return;
          setState({ enabled: body.enabled === true, unread: Number(body.unread) || 0 });
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("messages:changed", load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("messages:changed", load);
    };
  }, [pathname]);

  return state;
}

/** Ask the sidebar badge to refresh now (after reading or sending). */
export function notifyMessagesChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("messages:changed"));
}
