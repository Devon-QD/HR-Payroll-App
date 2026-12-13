/**
 * The five separate states of an asset (enterprise phase A, brief §13):
 * lifecycle, operational, assignment, condition and verification.
 *
 * Until operations can change them independently, lifecycle and operational
 * status are read from the stored register status, and assignment and
 * verification status from the custody and verification history. This file
 * is the one place those readings are made, so every page shows the same
 * answer and no second, editable copy can disagree with the record.
 *
 * Client-safe (no Prisma import).
 */

export type LifecycleStatus = "ACTIVE" | "INACTIVE" | "PENDING_DISPOSAL" | "RETIRED" | "DISPOSED";
export type OperationalStatus = "AVAILABLE" | "IN_SERVICE" | "IN_STORAGE" | "UNDER_REPAIR" | "OUT_OF_SERVICE" | "MISSING" | "UNKNOWN";
export type AssignmentStatus = "UNASSIGNED" | "ASSIGNED" | "PENDING_ACKNOWLEDGEMENT" | "TEMPORARILY_LOANED" | "RETURN_PENDING" | "RETURNED";
export type VerificationStatus = "VERIFIED" | "AWAITING_VERIFICATION" | "VERIFICATION_OVERDUE" | "DISCREPANCY" | "NOT_YET_VERIFIED";

export const LIFECYCLE_LABELS: Record<LifecycleStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  PENDING_DISPOSAL: "Pending disposal",
  RETIRED: "Retired",
  DISPOSED: "Disposed",
};

export const OPERATIONAL_LABELS: Record<OperationalStatus, string> = {
  AVAILABLE: "Available",
  IN_SERVICE: "In service",
  IN_STORAGE: "In storage",
  UNDER_REPAIR: "Under repair",
  OUT_OF_SERVICE: "Out of service",
  MISSING: "Missing",
  UNKNOWN: "Unknown",
};

export const ASSIGNMENT_LABELS: Record<AssignmentStatus, string> = {
  UNASSIGNED: "Unassigned",
  ASSIGNED: "Assigned",
  PENDING_ACKNOWLEDGEMENT: "Pending acknowledgement",
  TEMPORARILY_LOANED: "On loan",
  RETURN_PENDING: "Return pending",
  RETURNED: "Returned",
};

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  VERIFIED: "Verified",
  AWAITING_VERIFICATION: "Awaiting verification",
  VERIFICATION_OVERDUE: "Verification overdue",
  DISCREPANCY: "Discrepancy identified",
  NOT_YET_VERIFIED: "Not yet verified",
};

/** Lifecycle from the register status. Lost and stolen assets are written off the active register but not disposed. */
export function lifecycleStatus(status: string): LifecycleStatus {
  switch (status) {
    case "RETIRED":
      return "RETIRED";
    case "LOST":
    case "STOLEN":
      return "INACTIVE";
    default:
      return "ACTIVE";
  }
}

/** Operational status from the register status. An assigned asset under repair stays assigned (custody is kept). */
export function operationalStatus(status: string): OperationalStatus {
  switch (status) {
    case "AVAILABLE":
      return "AVAILABLE";
    case "ASSIGNED":
      return "IN_SERVICE";
    case "IN_REPAIR":
      return "UNDER_REPAIR";
    // Back, but not to be issued until somebody has looked at it.
    case "AWAITING_CHECK":
    case "RETIRED":
      return "OUT_OF_SERVICE";
    case "LOST":
    case "STOLEN":
      return "MISSING";
    default:
      return "UNKNOWN";
  }
}

export type OpenCustody = {
  employeeId: string | null;
  locationId: string | null;
  assignmentType: string;
  expectedReturnAt: string | Date | null;
  receiptAcknowledgedAt: string | Date | null;
} | null;

/**
 * Assignment status from the open custody row. A person who has not yet
 * confirmed receipt is "pending acknowledgement"; a loan, or any custody with
 * a due date, is "on loan". Custody held by a location needs no acknowledgement.
 */
export function assignmentStatus(open: OpenCustody): AssignmentStatus {
  if (!open) return "UNASSIGNED";
  if (open.assignmentType === "LOAN" || open.expectedReturnAt) return "TEMPORARILY_LOANED";
  if (open.employeeId && !open.receiptAcknowledgedAt) return "PENDING_ACKNOWLEDGEMENT";
  return "ASSIGNED";
}

export type VerificationLineFact = {
  observation: string;
  observedAt: string | Date | null;
  reconciledAt: string | Date | null;
  campaignStatus: string;
};

/** How long a verification stays current before it is overdue (until verification policies are configurable). */
export const DEFAULT_VERIFICATION_INTERVAL_DAYS = 365;

/**
 * Verification status from the asset's verification lines (history is never
 * overwritten; the latest observation decides). A missing or unexpected
 * observation that has not been reconciled is a discrepancy; a line still
 * pending in an open campaign is awaiting verification.
 */
export function verificationStatus(
  lines: readonly VerificationLineFact[],
  today: Date,
  intervalDays = DEFAULT_VERIFICATION_INTERVAL_DAYS,
): { status: VerificationStatus; lastVerifiedAt: Date | null } {
  const observed = lines
    .filter((line) => line.observation !== "PENDING" && line.observedAt)
    .map((line) => ({ ...line, at: new Date(line.observedAt as string | Date) }))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const latest = observed[0] ?? null;
  const lastSighting = observed.find((line) => line.observation === "OK" || line.observation === "DAMAGED") ?? null;
  const lastVerifiedAt = lastSighting ? lastSighting.at : null;

  if (latest && (latest.observation === "MISSING" || latest.observation === "UNEXPECTED") && !latest.reconciledAt) {
    return { status: "DISCREPANCY", lastVerifiedAt };
  }
  if (lines.some((line) => line.observation === "PENDING" && line.campaignStatus === "OPEN")) {
    return { status: "AWAITING_VERIFICATION", lastVerifiedAt };
  }
  if (!lastVerifiedAt) return { status: "NOT_YET_VERIFIED", lastVerifiedAt: null };
  const ageDays = (today.getTime() - lastVerifiedAt.getTime()) / 86_400_000;
  return { status: ageDays > intervalDays ? "VERIFICATION_OVERDUE" : "VERIFIED", lastVerifiedAt };
}
