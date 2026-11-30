import { safeRedirectPath } from "@/src/lib/safe-redirect";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import type { UserNotificationRecord } from "@/src/modules/notifications/data/get-user-notifications";

import type {
  AttentionItem,
  AttentionUrgency,
} from "@/src/core/attention/types";

/** Safe internal path only — rejects protocol-relative / absolute URLs. */
export function safeAttentionHref(
  value: string | null | undefined,
): string | null {
  const safe = safeRedirectPath(value, "");
  return safe || null;
}

/** Path + sorted query for overlap checks (fragment ignored). */
export function normalizeAttentionHref(href: string): string {
  const [pathPart, query = ""] = href.split("?");
  const path = pathPart.replace(/\/+$/, "") || "/";
  if (!query) return path;
  const params = new URLSearchParams(query);
  const keys = [...params.keys()].sort();
  const normalized = new URLSearchParams();
  for (const key of keys) {
    for (const value of params.getAll(key)) {
      normalized.append(key, value);
    }
  }
  const q = normalized.toString();
  return q ? `${path}?${q}` : path;
}

export function attentionHrefsOverlap(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = safeAttentionHref(a);
  const right = safeAttentionHref(b);
  if (!left || !right) return false;
  return normalizeAttentionHref(left) === normalizeAttentionHref(right);
}

export function mapNeedsYouToAttentionItem(
  action: NeedsYouAction,
): AttentionItem {
  return {
    id: `op:${action.id}`,
    source: "operational",
    title: action.title,
    reason: action.reason,
    href: action.href,
    urgency: action.urgency,
    category: action.category,
  };
}

function urgencyFromSeverity(severity: string): AttentionUrgency {
  switch (severity) {
    case "CRITICAL":
    case "ERROR":
      return "high";
    case "WARNING":
      return "medium";
    default:
      return "low";
  }
}

export function mapNotificationToAttentionItem(
  notification: UserNotificationRecord,
): AttentionItem {
  return {
    id: `notif:${notification.notificationId}`,
    source: "notification",
    title: notification.title,
    reason: notification.message?.replaceAll("\n", " ").trim() || "",
    href: safeAttentionHref(notification.actionUrl),
    urgency: urgencyFromSeverity(notification.severity),
    category: notification.moduleKey.trim().toLowerCase() || "core",
    notificationId: notification.notificationId,
    read: notification.status !== "UNREAD",
    createdAt: notification.createdAt,
  };
}

const urgencyRank: Record<AttentionUrgency, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

/**
 * Merge operational + notification items. When a notification deep-links to the
 * same place as a live Needs-you row, drop the notification from the unified
 * list so the two surfaces stop competing (DB row still exists for mark-read).
 */
export function mergeAttentionItems(
  operational: AttentionItem[],
  notifications: AttentionItem[],
): AttentionItem[] {
  const opHrefs = new Set(
    operational
      .map((item) => safeAttentionHref(item.href))
      .filter((href): href is string => Boolean(href))
      .map(normalizeAttentionHref),
  );

  const uniqueNotifications = notifications.filter((item) => {
    const href = safeAttentionHref(item.href);
    if (!href) return true;
    return !opHrefs.has(normalizeAttentionHref(href));
  });

  return [...operational, ...uniqueNotifications].sort((a, b) => {
    const urgencyDelta = urgencyRank[a.urgency] - urgencyRank[b.urgency];
    if (urgencyDelta !== 0) return urgencyDelta;
    // Operational before alerts at same urgency; then newer notifications first.
    if (a.source !== b.source) {
      return a.source === "operational" ? -1 : 1;
    }
    const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
    return bTime - aTime;
  });
}

/** Notifications whose deep links are already covered by Needs you. */
export function notificationIdsCoveredByOperational(
  operational: AttentionItem[],
  notifications: AttentionItem[],
): Set<string> {
  const opHrefs = new Set(
    operational
      .map((item) => safeAttentionHref(item.href))
      .filter((href): href is string => Boolean(href))
      .map(normalizeAttentionHref),
  );
  const covered = new Set<string>();
  for (const item of notifications) {
    if (!item.notificationId) continue;
    const href = safeAttentionHref(item.href);
    if (href && opHrefs.has(normalizeAttentionHref(href))) {
      covered.add(item.notificationId);
    }
  }
  return covered;
}
