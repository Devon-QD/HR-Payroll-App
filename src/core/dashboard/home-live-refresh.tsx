"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

import { useNavCounts } from "@/src/modules/communication/nav-counts/use-nav-counts";

/** Away this long, Home reads its data again when the tab comes back. */
const STALE_AFTER_MS = 3 * 60_000;

/**
 * Keeps Home current without a reload. It reuses the sidebar's one shared
 * count check (every 30 s while the tab shows): when the To do count moves —
 * something was added, or someone else dealt with an item — Home re-reads its
 * data. Coming back to the tab after a few minutes does the same. Never while
 * a dialog or side panel is open, so it can't move things mid-decision; it
 * catches up when that closes.
 */
export function HomeLiveRefresh() {
  const router = useRouter();
  const { inbox } = useNavCounts();
  const seen = useRef<number | null>(null);
  const owed = useRef(false);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    const busy = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
    const refresh = () => {
      if (busy()) {
        owed.current = true;
        return;
      }
      owed.current = false;
      router.refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current === null ? 0 : Date.now() - hiddenAt.current;
      hiddenAt.current = null;
      if (away >= STALE_AFTER_MS) refresh();
    };
    // Catch up once the panel or dialog that held a refresh closes.
    const observer = new MutationObserver(() => {
      if (owed.current && !busy()) refresh();
    });
    observer.observe(document.body, { childList: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router]);

  useEffect(() => {
    if (inbox === undefined || inbox === null) return;
    if (seen.current !== null && seen.current !== inbox) {
      const pending = document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
      if (pending) owed.current = true;
      else router.refresh();
    }
    seen.current = inbox;
  }, [inbox, router]);

  return null;
}
