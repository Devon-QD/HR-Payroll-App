/**
 * Payslip release + secure delivery helpers (Payroll Phase C).
 *
 * Status stays POSTED (frozen calc). Release is a separate gate via
 * `releasedAt` / `emailDeliveryStatus` before employee self-service + email.
 */

import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";

export const PAYSLIP_EMAIL_DELIVERY_STATUSES = [
  "PENDING",
  "SENT",
  "FAILED",
  "SKIPPED",
] as const;

export type PayslipEmailDeliveryStatusValue =
  (typeof PAYSLIP_EMAIL_DELIVERY_STATUSES)[number];

export type PayslipReleaseRow = {
  status: string;
  releasedAt: Date | string | null;
  emailDeliveryStatus?: PayslipEmailDeliveryStatusValue | null;
};

/** Absolute self-service URL for a released payslip. */
export function buildPayslipSecureUrl(
  payslipId: string,
  baseUrl?: string | null,
): string {
  const trimmedId = payslipId.trim();
  if (!trimmedId) {
    throw new Error("Something went wrong opening this payslip. Refresh the page and try again.");
  }

  const rawBase =
    (baseUrl ?? process.env.APP_BASE_URL)?.replace(/\/$/, "") ||
    "http://localhost:3100";
  const path = `/me/payslip?payslipId=${encodeURIComponent(trimmedId)}`;

  if (rawBase.startsWith("http://") || rawBase.startsWith("https://")) {
    return `${rawBase}${path}`;
  }

  return `http://${rawBase}${path}`;
}

/** Posted (or later) runs may release payslips. */
export function canReleasePayRunPayslips(payRunStatus: string): boolean {
  return isPayRunPosted(payRunStatus);
}

/** POSTED and not yet released. */
export function isPayslipEligibleForRelease(row: PayslipReleaseRow): boolean {
  return row.status === "POSTED" && row.releasedAt == null;
}

export type PayslipDeliverySummary = {
  postedCount: number;
  releasedCount: number;
  pendingCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  unreleasedCount: number;
  /** False when no email server is set up: releasing is all there is to do. */
  emailOn: boolean;
};

/**
 * With no email server set up nothing can be emailed, so emails are not
 * counted as waiting, failed or skipped: a released payslip is finished.
 */
export function summarizePayslipDelivery(
  rows: PayslipReleaseRow[],
  emailOn: boolean,
): PayslipDeliverySummary {
  const summary: PayslipDeliverySummary = {
    postedCount: 0,
    releasedCount: 0,
    pendingCount: 0,
    sentCount: 0,
    failedCount: 0,
    skippedCount: 0,
    unreleasedCount: 0,
    emailOn,
  };

  for (const row of rows) {
    if (row.status !== "POSTED") {
      continue;
    }

    summary.postedCount += 1;

    if (row.releasedAt == null) {
      summary.unreleasedCount += 1;
      continue;
    }

    summary.releasedCount += 1;
    if (!emailOn && row.emailDeliveryStatus !== "SENT") continue;

    switch (row.emailDeliveryStatus) {
      case "PENDING":
        summary.pendingCount += 1;
        break;
      case "SENT":
        summary.sentCount += 1;
        break;
      case "FAILED":
        summary.failedCount += 1;
        break;
      case "SKIPPED":
        summary.skippedCount += 1;
        break;
      default:
        break;
    }
  }

  return summary;
}

/** Map email-queue terminal status onto payslip delivery status. */
export function payslipDeliveryStatusFromEmailQueue(
  emailStatus: string,
): PayslipEmailDeliveryStatusValue | null {
  if (emailStatus === "SENT") {
    return "SENT";
  }
  if (emailStatus === "FAILED") {
    return "FAILED";
  }
  if (emailStatus === "PENDING" || emailStatus === "PROCESSING") {
    return "PENDING";
  }
  return null;
}

/** Short label for row / badge copy. */
export function payslipEmailDeliveryStatusLabel(
  status: PayslipEmailDeliveryStatusValue | null | undefined,
): string | null {
  switch (status) {
    case "PENDING":
      return "Email pending";
    case "SENT":
      return "Emailed";
    case "FAILED":
      return "Email failed";
    case "SKIPPED":
      return "No email";
    default:
      return null;
  }
}

/**
 * Safe to retry: failed queue rows, or skipped (no address) once an address
 * exists. Never invents a "sent" outcome.
 */
export function canRetryPayslipEmailDelivery(row: {
  status: string;
  releasedAt: Date | string | null;
  emailDeliveryStatus?: PayslipEmailDeliveryStatusValue | null;
}): boolean {
  if (row.status !== "POSTED" || row.releasedAt == null) {
    return false;
  }
  return (
    row.emailDeliveryStatus === "FAILED" ||
    row.emailDeliveryStatus === "SKIPPED"
  );
}
