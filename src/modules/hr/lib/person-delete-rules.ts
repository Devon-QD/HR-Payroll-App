/**
 * Deleting a person added in error (owner request, 4 Dec 2026).
 *
 * Rules:
 * - HR with people.manage, from the person's record;
 * - only while Settings → Security switches is on;
 * - never someone who has been on a posted pay run (a payslip on a posted,
 *   reconciled or closed run): their pay history must stay;
 * - not while they are on a draft or approved pay run: remove their line
 *   first, as for an expense claim;
 * - not yourself, and not the protected default administrator's own person;
 * - a reason is required.
 *
 * It is a soft delete: the person is hidden everywhere and kept for the
 * audit trail, and their number is never given out again.
 */

import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";

export const PERSON_DELETE_REASON_MIN_LENGTH = 3;

/** Pay runs whose payslips are posted pay history. */
export const POSTED_PAY_RUN_STATUSES = ["POSTED", "RECONCILED", "CLOSED"] as const;
/** Pay runs still being prepared. */
export const OPEN_PAY_RUN_STATUSES = ["DRAFT", "APPROVED"] as const;

/** Leave requests still waiting for a decision: cancelled on delete. */
export const PENDING_LEAVE_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "AWAITING_ACKNOWLEDGEMENT",
  "PENDING_APPROVAL",
  "MANAGER_APPROVED",
] as const;

/** Contracts not yet ended: cancelled on delete (made for the same mistake). */
export const UNFINISHED_CONTRACT_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "AWAITING_SIGNATURE",
  "ACTIVE",
] as const;

export type PersonDeleteFacts = {
  deletionAllowed: boolean;
  canManagePeople: boolean;
  alreadyDeleted: boolean;
  postedPayslipCount: number;
  openPayRunCount: number;
  isSelf: boolean;
  isProtectedAdministrator: boolean;
};

export type PersonDeleteDecision =
  | { ok: true }
  | { ok: false; reason: PersonDeleteRefusal; message: string };

export type PersonDeleteRefusal =
  | "no-permission"
  | "deletion-off"
  | "already-deleted"
  | "posted-pay"
  | "open-pay-run"
  | "self"
  | "protected-administrator";

export const PERSON_DELETE_MESSAGES: Record<PersonDeleteRefusal, string> = {
  "no-permission": "Only HR can delete a person.",
  "deletion-off": RECORD_DELETION_OFF_MESSAGE,
  "already-deleted": "This person has already been deleted.",
  "posted-pay":
    "This person has been on a posted pay run, so their record must be kept. End their employment instead.",
  "open-pay-run":
    "This person is on a pay run that isn't posted yet. Remove them from that pay run first.",
  self: "You can't delete your own record.",
  "protected-administrator":
    "This person is linked to the main administrator account and can't be deleted.",
};

/** Whether the person can be deleted at all (shown before asking for a reason). */
export function decidePersonDelete(facts: PersonDeleteFacts): PersonDeleteDecision {
  const refuse = (reason: PersonDeleteRefusal): PersonDeleteDecision => ({
    ok: false,
    reason,
    message: PERSON_DELETE_MESSAGES[reason],
  });
  if (!facts.canManagePeople) return refuse("no-permission");
  if (!facts.deletionAllowed) return refuse("deletion-off");
  if (facts.alreadyDeleted) return refuse("already-deleted");
  if (facts.isSelf) return refuse("self");
  if (facts.isProtectedAdministrator) return refuse("protected-administrator");
  if (facts.postedPayslipCount > 0) return refuse("posted-pay");
  if (facts.openPayRunCount > 0) return refuse("open-pay-run");
  return { ok: true };
}

/** The reason typed by HR, trimmed; null when it is too short. */
export function parsePersonDeleteReason(raw: unknown): string | null {
  const reason = typeof raw === "string" ? raw.trim() : "";
  return reason.length >= PERSON_DELETE_REASON_MIN_LENGTH ? reason.slice(0, 500) : null;
}
