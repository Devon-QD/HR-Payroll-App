/**
 * Loan due-date helpers around AssetAssignment.expectedReturnAt.
 *
 * Field usage (shared with hub metrics / Needs you / scheduled jobs):
 * - Written when assigning with type LOAN (required) or optionally other types.
 * - "Overdue loan" = open assignment (returnedAt null) with expectedReturnAt < start of today (UTC date).
 * - Metrics siblings should filter via returnedAt: null + expectedReturnAt not null / lt today.
 */

export const ASSET_DISPOSAL_STATUSES = [
  "RETIRED",
  "LOST",
  "STOLEN",
] as const;

export type AssetDisposalStatus = (typeof ASSET_DISPOSAL_STATUSES)[number];

export function isAssetDisposalStatus(
  value: string | null | undefined,
): value is AssetDisposalStatus {
  return (
    value === "RETIRED" || value === "LOST" || value === "STOLEN"
  );
}

export function startOfUtcDay(value = new Date()): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

export function addUtcDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** True when an open loan's expectedReturnAt is strictly before today's UTC date. */
export function isLoanOverdue(
  expectedReturnAt: Date | string | null | undefined,
  today = startOfUtcDay(),
): boolean {
  if (!expectedReturnAt) return false;
  const due =
    typeof expectedReturnAt === "string"
      ? new Date(
          expectedReturnAt.includes("T")
            ? expectedReturnAt
            : `${expectedReturnAt.slice(0, 10)}T00:00:00.000Z`,
        )
      : expectedReturnAt;
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < today.getTime();
}

export function daysPastDue(
  expectedReturnAt: Date | string,
  today = startOfUtcDay(),
): number {
  const due =
    typeof expectedReturnAt === "string"
      ? new Date(
          expectedReturnAt.includes("T")
            ? expectedReturnAt
            : `${expectedReturnAt.slice(0, 10)}T00:00:00.000Z`,
        )
      : expectedReturnAt;
  return Math.ceil((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
}
