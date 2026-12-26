import { isPayRunMutable } from "@/src/modules/payroll/lib/pay-run-lifecycle";

/** Undoing the approval of a gratuity, and which other steps that allows. Client-safe. */

type PayRunState = { runNumber: string; status: string } | null;

/** Whether the screen offers "Undo approval". The server decides with `undoApprovalBlocker`. */
export function canUndoGratuityApproval(status: string): boolean {
  return status === "APPROVED" || status === "SCHEDULED";
}

/** Why an amount can't come off the pay run it is on, or null. */
export function payRunHoldsGratuity(payRun: PayRunState): string | null {
  if (!payRun || payRun.status === "DRAFT") return null;
  if (isPayRunMutable(payRun.status)) {
    return `This gratuity is on pay run ${payRun.runNumber}, which is approved. Open that pay run and choose Calculate all employees to make it a draft again, then come back here.`;
  }
  return `This gratuity was already paid on pay run ${payRun.runNumber}. If the amount was wrong, put the difference right with a correction pay run.`;
}

/**
 * Why the approval can't be undone, in words for the person, or null. On a
 * draft pay run it can: the gratuity comes off that run in the same step.
 */
export function undoApprovalBlocker(input: {
  status: string;
  taxRemittanceStatus: string;
  payRun: PayRunState;
}): string | null {
  const held = payRunHoldsGratuity(input.payRun);
  if (input.status === "PAID") {
    return held ?? "This gratuity was already paid. If the amount was wrong, put the difference right with a correction pay run.";
  }
  if (!canUndoGratuityApproval(input.status)) {
    return "This gratuity isn't approved, so there is no approval to undo. Refresh the page to see where it is now.";
  }
  if (held) return held;
  if (input.taxRemittanceStatus === "REMITTED") {
    return "The tax on this gratuity is marked as paid over. Undo that first, then undo the approval.";
  }
  return null;
}

/** Why a gratuity can't be worked out again, or null. */
export function recalculateBlocker(status: string): string | null {
  switch (status) {
    case "APPROVED":
      return "This gratuity is already approved, so it can't be worked out again. If it was approved by mistake, choose Undo approval first.";
    case "SCHEDULED":
      return "This gratuity is already approved and on a pay run, so it can't be worked out again. If it was approved by mistake, choose Undo approval first.";
    case "PAID":
      return "This gratuity is already paid, so it can't be worked out again. If the amount was wrong, put the difference right with a correction pay run.";
    default:
      return null;
  }
}

/** The step it was at before approval: an estimate while the contract was still running. */
export function statusBeforeApproval(input: { snapshot: unknown; calculatedAt: Date | null }): "ESTIMATED" | "CALCULATED" {
  const saved = input.snapshot as { calculatedAt?: unknown; contract?: { endDate?: unknown } } | null;
  const end = saved?.contract?.endDate;
  const on = saved?.calculatedAt;
  if (typeof end === "string" && typeof on === "string") {
    return end.slice(0, 10) > on.slice(0, 10) ? "ESTIMATED" : "CALCULATED";
  }
  return input.calculatedAt ? "CALCULATED" : "ESTIMATED";
}

export type UndoneApproval = {
  approvedByUserId: string | null;
  approvedAt: string | null;
  undoneByUserId: string | null;
  undoneAt: string;
  reason: string;
};

/** Reads an undo back from its audit entry, the only place it is kept. */
export function readUndoneApproval(event: { userId: string | null; createdAt: Date; oldValues: unknown; newValues: unknown }): UndoneApproval | null {
  const after = event.newValues as { approvalUndone?: unknown; reason?: unknown } | null;
  if (after?.approvalUndone !== true) return null;
  const before = event.oldValues as { approvedByUserId?: unknown; approvedAt?: unknown } | null;
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    approvedByUserId: text(before?.approvedByUserId),
    approvedAt: text(before?.approvedAt),
    undoneByUserId: event.userId,
    undoneAt: event.createdAt.toISOString(),
    reason: text(after.reason) ?? "",
  };
}
