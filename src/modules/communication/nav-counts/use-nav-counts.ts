"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

import {
  EMPTY_NAV_COUNTS,
  NAV_COUNTS_POLL_MS,
  type NavCounts,
  parseNavCounts,
  parseTodoExtra,
} from "@/src/modules/communication/nav-counts/nav-count-rules";

/** Events that ask for an immediate refresh (after reading or acting on something). */
const REFRESH_EVENTS = ["nav-counts:changed", "inbox:changed", "messages:changed"] as const;

/**
 * Every sidebar count (and the bell's To do part) from one endpoint
 * (/api/nav-counts), shared by every component that shows a count: ONE
 * poller, every 30 s while the tab is visible, after each navigation, when
 * the tab comes back, and on the refresh events above. The To do tab can
 * push its exact count ("inbox:count").
 */
let state: NavCounts = EMPTY_NAV_COUNTS;
let todoExtra: number | null = null;
const listeners = new Set<() => void>();
let inFlight = false;
let stop: (() => void) | null = null;

function emit(next: NavCounts) {
  state = next;
  for (const listener of listeners) listener();
}

function load() {
  if (typeof document === "undefined" || document.visibilityState === "hidden" || inFlight) return;
  inFlight = true;
  fetch("/api/nav-counts", { cache: "no-store", credentials: "same-origin" })
    .then(async (response) => {
      // Always read the body, or the request stays open.
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        todoExtra = parseTodoExtra(body);
        emit(parseNavCounts(body));
      }
    })
    .catch(() => {})
    .finally(() => {
      inFlight = false;
    });
}

function start(): () => void {
  load();
  const timer = window.setInterval(load, NAV_COUNTS_POLL_MS);
  const onVisible = () => {
    if (document.visibilityState === "visible") load();
  };
  const onInboxCount = (event: Event) => {
    const count = (event as CustomEvent<number>).detail;
    if (typeof count === "number") emit({ ...state, inbox: count });
  };
  document.addEventListener("visibilitychange", onVisible);
  for (const name of REFRESH_EVENTS) window.addEventListener(name, load);
  window.addEventListener("inbox:count", onInboxCount);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    for (const name of REFRESH_EVENTS) window.removeEventListener(name, load);
    window.removeEventListener("inbox:count", onInboxCount);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) stop = start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stop?.();
      stop = null;
    }
  };
}

export function useNavCounts(): NavCounts {
  const pathname = usePathname();
  const counts = useSyncExternalStore(subscribe, () => state, () => EMPTY_NAV_COUNTS);
  // Navigating is a good moment to refresh (shared: one request at a time).
  useEffect(() => {
    load();
  }, [pathname]);
  return counts;
}

/** For the bell: To do items waiting (all) and those it adds to its own count. */
export function useBellTodo(): { todo: number; extra: number } {
  const counts = useNavCounts();
  return { todo: counts.inbox ?? 0, extra: todoExtra ?? 0 };
}

/** Ask the sidebar to refresh every count now. */
export function notifyNavCountsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("nav-counts:changed"));
}
