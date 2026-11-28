/**
 * Shared attention DTO — bridges dashboard “Needs you” (live operational queues)
 * and actionable in-app notifications into one inbox model.
 *
 * Persistence stays source-specific:
 * - operational → cookie/localStorage dismissals (UI-only)
 * - notification → NotificationRecipient status (read / dismissed)
 */

export type AttentionSource = "operational" | "notification";

export type AttentionUrgency = "high" | "medium" | "low";

export type AttentionItem = {
  id: string;
  source: AttentionSource;
  title: string;
  reason: string;
  href: string | null;
  urgency: AttentionUrgency;
  /** Needs-you category id, or notification moduleKey. */
  category: string;
  /** Present when source === "notification". */
  notificationId?: string;
  read?: boolean;
  createdAt?: string;
};
