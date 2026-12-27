/**
 * Pay engine, step 1: the one place that decides what can happen to a pay
 * run next, and who may do it. Pages ask this instead of comparing status
 * strings, and the server actions refuse with the same reasons, so a button
 * is shown only when pressing it would work — or it is replaced by the
 * reason it can't be used.
 *
 * Client-safe: pure, no Prisma. The server works out the inputs
 * (get-pay-run-moves.ts) from the run, the Approval policy and the audit
 * record of who prepared the run.
 */
import { mayApproveAsChecker } from "@/src/modules/approvals/lib/editable-policies";
import {
  canApprovePayRun,
  canClosePayRun,
  canDeletePayRun,
  canPostPayRun,
  canRecalculatePayRun,
  canReconcilePayRun,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { OUT_OF_DATE_REASON } from "@/src/modules/payroll/lib/pay-engine-job-status";

export const PAY_RUN_MOVE_KEYS = ["recalculate", "approve", "post", "reconcile", "close", "delete"] as const;
export type PayRunMoveKey = (typeof PAY_RUN_MOVE_KEYS)[number];

/**
 * allowed: the viewer can make this move now.
 * reason: why not, when the viewer would otherwise expect the button
 * (shown in its place). null when the move simply doesn't apply.
 */
export type PayRunMove = { allowed: boolean; reason: string | null };
export type PayRunMoves = Record<PayRunMoveKey, PayRunMove>;

export type PayRunMovesInput = {
  status: string;
  approvedById: string | null;
  /** Everyone who created, calculated or changed lines on the run. */
  preparerUserIds: readonly (string | null)[];
  /** Two-person rule from the Approval policy (`payroll:run` separateFromPreparer). */
  twoPerson: boolean;
  recordDeletionAllowed: boolean;
  /**
   * Pay engine step 2: why the run is held while background work changes
   * its figures (e.g. a rate change recalculating it), or null.
   */
  busy?: string | null;
  /** Pay engine step 3: pay data changed since the run was approved. */
  outOfDate?: boolean;
  viewer: {
    userId: string;
    /** payroll.manage: prepare, post, reconcile, close, delete. */
    canManage: boolean;
    /** Matches the `payroll:run` approval route (permission or position). */
    onApproverRoute: boolean;
  };
};

/** Who can approve a run that is still open, and what calculating it would cost the viewer. */
export type PayRunApproval = {
  /** Other people who can approve it now; the viewer is left out. */
  names: string[];
  /** The viewer can approve now, but not once they press Calculate all. */
  calculatingGivesItUp: boolean;
  /** One person prepares, another approves, another posts. */
  twoPerson: boolean;
};

/** "Maya Chen", "Maya Chen or Ben Ali", "Maya Chen, Ben Ali or 2 others". */
export function approverNames(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  if (names.length <= 2) return names.join(" or ");
  if (names.length === 3) return `${names[0]}, ${names[1]} or ${names[2]}`;
  return `${names[0]}, ${names[1]} or ${names.length - 2} others`;
}

/** Shown to someone who prepared the run, in place of the Approve button. */
export function preparedItText(names: readonly string[]): string {
  const who = approverNames(names);
  return who
    ? `You prepared this run, so ${who} can approve it`
    : "You prepared this run, and nobody else can approve it yet. Choose who can in Settings, Approval routes.";
}

/** One line under the next step of an open run: who does what from here. */
export function whoDoesWhat(status: string, moves: PayRunMoves, approval: PayRunApproval | null): string | null {
  if (!approval) return null;
  const who = approverNames(approval.names);
  // Only the approver may not post it, so whoever prepared it can.
  const thenPost = approval.twoPerson ? " After that, another payroll officer posts it." : "";
  if (status === "APPROVED") {
    if (moves.post.reason === APPROVED_IT_REASON) return "You approved this run, so another payroll officer posts it.";
    return moves.post.allowed ? "It has been approved, so you can post it." : null;
  }
  if (status !== "DRAFT") return null;
  if (moves.approve.reason === PREPARED_IT_REASON) return who ? `${preparedItText(approval.names)}. After that, you can post it.` : preparedItText(approval.names);
  if (moves.approve.allowed) {
    const cost = approval.calculatingGivesItUp ? " If you calculate it yourself, you can no longer approve it." : "";
    return `You can approve this run.${thenPost}${cost}`;
  }
  return who ? `${who} can approve this run.${thenPost}` : null;
}

const ALLOWED: PayRunMove = { allowed: true, reason: null };
const NOT_APPLICABLE: PayRunMove = { allowed: false, reason: null };
const blocked = (reason: string): PayRunMove => ({ allowed: false, reason });

export const PREPARED_IT_REASON = "You prepared this pay run, so someone else approves it.";
export const APPROVED_IT_REASON = "You approved this pay run, so another payroll officer posts it.";

export const BUSY_RECALCULATING_REASON = "This pay run is being recalculated in the background. Wait for it to finish.";

export function payRunMoves(input: PayRunMovesInput): PayRunMoves {
  const moves = basicMoves(input);
  if (!input.busy) return moves;
  // Figures are changing: nothing that reads or replaces them can happen yet.
  const hold = (move: PayRunMove): PayRunMove => (move.allowed || move.reason ? blocked(input.busy!) : move);
  return { ...moves, recalculate: hold(moves.recalculate), approve: hold(moves.approve), post: hold(moves.post), delete: hold(moves.delete) };
}

function basicMoves(input: PayRunMovesInput): PayRunMoves {
  const { status, viewer } = input;
  return {
    recalculate: viewer.canManage && canRecalculatePayRun(status) ? ALLOWED : NOT_APPLICABLE,
    approve: approveMove(input),
    post: postMove(input),
    reconcile: viewer.canManage && canReconcilePayRun(status) ? ALLOWED : NOT_APPLICABLE,
    close: viewer.canManage && canClosePayRun(status) ? ALLOWED : NOT_APPLICABLE,
    delete:
      viewer.canManage && canDeletePayRun(status, input.recordDeletionAllowed) ? ALLOWED : NOT_APPLICABLE,
  };
}

function approveMove(input: PayRunMovesInput): PayRunMove {
  if (!canApprovePayRun(input.status) || !input.viewer.onApproverRoute) return NOT_APPLICABLE;
  const independent = mayApproveAsChecker({
    actorUserId: input.viewer.userId,
    preparerUserIds: input.preparerUserIds,
    separateFromPreparer: input.twoPerson,
  });
  return independent ? ALLOWED : blocked(PREPARED_IT_REASON);
}

function postMove(input: PayRunMovesInput): PayRunMove {
  if (!input.viewer.canManage || !canPostPayRun(input.status)) return NOT_APPLICABLE;
  if (input.outOfDate) return blocked(OUT_OF_DATE_REASON);
  if (input.twoPerson && input.approvedById === input.viewer.userId) return blocked(APPROVED_IT_REASON);
  return ALLOWED;
}

/** The pay-run part of an audit record that marks its author as a preparer. */
export function preparedPayRunMark(payRunId: string): { preparedPayRunId: string } {
  return { preparedPayRunId: payRunId };
}
