/** Who may name or change the colleague covering a leave request (client-safe). */

const CLOSED_STATUSES: ReadonlySet<string> = new Set([
  "DRAFT",
  "REJECTED",
  "CANCELLED",
  "WITHDRAWN",
  "RETURNED",
]);

/**
 * The person on leave, HR (leave.manage) or anyone on the request's route may
 * change the cover, until the leave has ended or the request is closed.
 * `endDate` and `today` are ISO days (YYYY-MM-DD).
 */
export function canChangeLeaveCover(input: {
  status: string;
  endDate: string;
  today: string;
  isOwner: boolean;
  canManageLeave: boolean;
  isOnRoute: boolean;
}): boolean {
  if (CLOSED_STATUSES.has(input.status)) return false;
  if (input.endDate < input.today) return false;
  return input.isOwner || input.canManageLeave || input.isOnRoute;
}
