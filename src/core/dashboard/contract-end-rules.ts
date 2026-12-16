/**
 * When a contract ending is already decided, so Home stops asking:
 * a renewal or extension is under way from it, or the person's leaving is
 * open. One list for Needs you and the decision card.
 */

/** A renewal or extension already under way from this contract. */
export const RENEWAL_IN_PROGRESS_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "AWAITING_SIGNATURE"] as const;

/** A leaving case still open for the person. */
export const OPEN_LEAVING_STATUSES = ["OPEN", "CLEARED"] as const;
