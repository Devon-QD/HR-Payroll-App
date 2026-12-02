"use client";

/**
 * The sidebar counts (Inbox included) come from useNavCounts
 * (src/modules/communication/nav-counts/use-nav-counts.ts).
 */

/** Ask the sidebar counts to refresh now (after reading or acting on an item). */
export function notifyInboxChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("inbox:changed"));
}
