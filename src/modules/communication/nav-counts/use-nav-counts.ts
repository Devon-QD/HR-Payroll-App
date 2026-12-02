"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import {
  EMPTY_NAV_COUNTS,
  NAV_COUNTS_POLL_MS,
  type NavCounts,
  parseNavCounts,
} from "@/src/modules/communication/nav-counts/nav-count-rules";

/** Events that ask for an immediate refresh (after reading or acting on something). */
const REFRESH_EVENTS = ["nav-counts:changed", "inbox:changed", "messages:changed"] as const;

/**
 * Every sidebar count from one endpoint (/api/nav-counts): polled every
 * 30 s while the tab is visible, after each navigation, when the tab comes
 * back, and on the refresh events above. The inbox page can push its exact
 * count ("inbox:count").
 */
export function useNavCounts(): NavCounts {
  const pathname = usePathname();
  const [counts, setCounts] = useState<NavCounts>(EMPTY_NAV_COUNTS);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/nav-counts", { cache: "no-store", credentials: "same-origin" })
        .then(async (response) => {
          // Always read the body, or the request stays open.
          const body: unknown = await response.json().catch(() => null);
          if (!cancelled && response.ok) setCounts(parseNavCounts(body));
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, NAV_COUNTS_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    const onInboxCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      if (typeof count === "number") setCounts((c) => ({ ...c, inbox: count }));
    };
    document.addEventListener("visibilitychange", onVisible);
    for (const name of REFRESH_EVENTS) window.addEventListener(name, load);
    window.addEventListener("inbox:count", onInboxCount);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      for (const name of REFRESH_EVENTS) window.removeEventListener(name, load);
      window.removeEventListener("inbox:count", onInboxCount);
    };
  }, [pathname]);

  return counts;
}

/** Ask the sidebar to refresh every count now. */
export function notifyNavCountsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("nav-counts:changed"));
}
