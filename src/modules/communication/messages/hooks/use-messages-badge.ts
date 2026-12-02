"use client";

/**
 * The Messages sidebar count (and whether Messages shows at all) comes from
 * useNavCounts (src/modules/communication/nav-counts/use-nav-counts.ts):
 * `messages: null` = hidden.
 */

/** Ask the sidebar counts to refresh now (after reading or sending). */
export function notifyMessagesChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("messages:changed"));
}
