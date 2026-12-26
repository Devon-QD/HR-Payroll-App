/**
 * Hard close policy for pay runs.
 *
 * Checklist steps remain progress UI. Closing a run requires the operational
 * gates below — or an explicit waive reason recorded on the audit event.
 *
 * Gates (Trinidad & Tobago payroll ops):
 *   1. Payments prepared
 *   2. Bank worksheet / ACH marked sent, OR run reconciled
 *   3. Posted payslips released (no pending release email backlog)
 *
 * Remittance (BIR / NIB / Health) is tracked on the period ledger and drives
 * the remit checklist step — it is intentionally not a close gate.
 */

export const PAY_RUN_CLOSE_GATE_IDS = [
  "payments_prepared",
  "disburse_sent_or_reconciled",
  "payslips_released",
] as const;

export type PayRunCloseGateId = (typeof PAY_RUN_CLOSE_GATE_IDS)[number];

export type PayRunCloseGate = {
  id: PayRunCloseGateId;
  label: string;
  satisfied: boolean;
  hint: string;
};

export type PayRunClosePolicyInput = {
  status: string;
  paymentPrepared: boolean;
  /**
   * True when any payment batch is RELEASED/RECONCILED (worksheet or ACH
   * marked sent), or the pay run itself is RECONCILED/CLOSED.
   */
  disburseSentOrReconciled: boolean;
  postedPayslipCount: number;
  unreleasedCount: number;
  releasePendingCount: number;
};

export type PayRunClosePolicyResult = {
  gates: PayRunCloseGate[];
  allSatisfied: boolean;
  blocking: PayRunCloseGate[];
};

export type PayRunCloseDecision =
  | { ok: true; waived: boolean; gates: PayRunCloseGate[] }
  | {
      ok: false;
      waived: false;
      gates: PayRunCloseGate[];
      message: string;
      fieldErrors?: { closeWaiveReason?: string };
    };

const GATE_LABEL: Record<PayRunCloseGateId, string> = {
  payments_prepared: "Payments prepared",
  disburse_sent_or_reconciled: "Sent to the bank",
  payslips_released: "Payslips released",
};

/** Batch statuses that count as worksheet/ACH sent to the bank. */
export const CLOSE_POLICY_SENT_BATCH_STATUSES = new Set([
  "RELEASED",
  "RECONCILED",
]);

export function batchStatusCountsAsDisburseSent(status: string): boolean {
  return CLOSE_POLICY_SENT_BATCH_STATUSES.has(status);
}

export function payslipsReleasedForClose(input: {
  postedPayslipCount: number;
  unreleasedCount: number;
  releasePendingCount: number;
}): boolean {
  if (input.postedPayslipCount === 0) {
    return true;
  }
  return input.unreleasedCount === 0 && input.releasePendingCount === 0;
}

export function evaluatePayRunCloseGates(
  input: PayRunClosePolicyInput,
): PayRunClosePolicyResult {
  const paymentsSatisfied = input.paymentPrepared;
  const disburseSatisfied =
    input.disburseSentOrReconciled ||
    input.status === "RECONCILED" ||
    input.status === "CLOSED";
  const releaseSatisfied = payslipsReleasedForClose(input);

  const gates: PayRunCloseGate[] = [
    {
      id: "payments_prepared",
      label: GATE_LABEL.payments_prepared,
      satisfied: paymentsSatisfied,
      hint: paymentsSatisfied
        ? "Payments are prepared"
        : "Prepare the payments first",
    },
    {
      id: "disburse_sent_or_reconciled",
      label: GATE_LABEL.disburse_sent_or_reconciled,
      satisfied: disburseSatisfied,
      hint: disburseSatisfied
        ? "Marked sent, or matched to the bank"
        : "Mark the payments sent, or match them to the bank statement",
    },
    {
      id: "payslips_released",
      label: GATE_LABEL.payslips_released,
      satisfied: releaseSatisfied,
      hint: releaseSatisfied
        ? "Everyone can see their payslip"
        : input.unreleasedCount > 0
          ? `${input.unreleasedCount} payslip${input.unreleasedCount === 1 ? "" : "s"} not released yet`
          : `${input.releasePendingCount} payslip email${input.releasePendingCount === 1 ? "" : "s"} still going out`,
    },
  ];

  const blocking = gates.filter((gate) => !gate.satisfied);
  return {
    gates,
    allSatisfied: blocking.length === 0,
    blocking,
  };
}

const MIN_WAIVE_REASON_LENGTH = 8;

export function normalizeCloseWaiveReason(
  reason: string | null | undefined,
): string | null {
  const trimmed = reason?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Decide whether close may proceed. When gates fail, a non-empty waive reason
 * (min length) is required and must be persisted on the audit event.
 */
export function decidePayRunClose(
  input: PayRunClosePolicyInput,
  waiveReason?: string | null,
): PayRunCloseDecision {
  const evaluation = evaluatePayRunCloseGates(input);
  if (evaluation.allSatisfied) {
    return { ok: true, waived: false, gates: evaluation.gates };
  }

  const reason = normalizeCloseWaiveReason(waiveReason);
  if (!reason) {
    const labels = evaluation.blocking.map((gate) => gate.label).join("; ");
    return {
      ok: false,
      waived: false,
      gates: evaluation.gates,
      message: `Not everything is done: ${labels}. Finish these, or give a reason for closing now.`,
      fieldErrors: {
        closeWaiveReason: "Say why you are closing it before everything is done.",
      },
    };
  }

  if (reason.length < MIN_WAIVE_REASON_LENGTH) {
    return {
      ok: false,
      waived: false,
      gates: evaluation.gates,
      message: `Write a reason of at least ${MIN_WAIVE_REASON_LENGTH} characters.`,
      fieldErrors: {
        closeWaiveReason: `Enter at least ${MIN_WAIVE_REASON_LENGTH} characters.`,
      },
    };
  }

  return { ok: true, waived: true, gates: evaluation.gates };
}
