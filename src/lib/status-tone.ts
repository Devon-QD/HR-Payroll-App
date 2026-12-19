/**
 * One status-to-colour map for the whole app (readability pass, v0.213.0).
 * The same word always looks the same, whichever module shows it:
 *
 * - neutral (grey):  Draft, Not started, Cancelled, Withdrawn, Archived, Closed
 * - info (blue):     Submitted, Pending, Waiting, In review, In progress
 * - success (green): Approved, Paid, Completed, Active, Posted, Issued
 * - warning (amber): Needs attention, Due soon, Returned for changes
 * - danger (red):    Rejected, Overdue, Failed
 *
 * Colour is never the only signal: every status badge also shows its word
 * (and the semantic badge variants add a dot). Module helpers
 * (src/config/ui-colors.ts, expense and stock request tones) read from here
 * and only add the words that belong to their own module.
 */

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

/** Badge variant for each tone (components/ui/badge.tsx). */
export const TONE_BADGE_VARIANT = {
  neutral: "secondary",
  info: "info",
  success: "success",
  warning: "warning",
  danger: "destructive",
} as const satisfies Record<StatusTone, string>;

export type ToneBadgeVariant = (typeof TONE_BADGE_VARIANT)[StatusTone];

/** Shared words, keyed by the stored status code (UPPER_SNAKE). */
export const STATUS_TONE = {
  // Not started yet, or no longer in play.
  DRAFT: "neutral",
  NOT_STARTED: "neutral",
  CANCELLED: "neutral",
  WITHDRAWN: "neutral",
  ARCHIVED: "neutral",
  CLOSED: "neutral",
  INACTIVE: "neutral",
  SUPERSEDED: "neutral",
  EXCLUDED: "neutral",
  SKIPPED: "neutral",
  NOT_APPLICABLE: "neutral",
  // Sent and waiting on someone else.
  SUBMITTED: "info",
  PENDING: "info",
  PENDING_APPROVAL: "info",
  WAITING: "info",
  IN_REVIEW: "info",
  UNDER_REVIEW: "info",
  IN_PROGRESS: "info",
  MANAGER_APPROVED: "info",
  AWAITING_ACKNOWLEDGEMENT: "info",
  SCHEDULED: "info",
  // Done, or good to go.
  APPROVED: "success",
  PAID: "success",
  COMPLETED: "success",
  ACTIVE: "success",
  POSTED: "success",
  RECONCILED: "success",
  ISSUED: "success",
  ACKNOWLEDGED: "success",
  RECEIVED: "success",
  SIGNED: "success",
  UPLOADED: "success",
  // Someone needs to look at it.
  NEEDS_ATTENTION: "warning",
  DUE_SOON: "warning",
  WARNING: "warning",
  // Went wrong or was refused.
  REJECTED: "danger",
  OVERDUE: "danger",
  FAILED: "danger",
} as const satisfies Record<string, StatusTone>;

const TONE_BY_KEY: Readonly<Record<string, StatusTone | undefined>> = STATUS_TONE;

function statusKey(status: string): string {
  return status.trim().toUpperCase().replace(/[\s-]+/g, "_");
}

/** The shared tone for a status, or null when the word is module-specific. */
export function statusTone(status: string): StatusTone | null {
  return TONE_BY_KEY[statusKey(status)] ?? null;
}

/** Badge variant for a shared status word, or null when it is not shared. */
export function sharedStatusBadgeVariant(status: string): ToneBadgeVariant | null {
  const tone = statusTone(status);
  return tone ? TONE_BADGE_VARIANT[tone] : null;
}
