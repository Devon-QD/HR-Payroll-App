/**
 * Operator disburse narrative on the pay-run payments path.
 *
 * Primary path (no NACHA invention):
 *   Prepare → Bank worksheet / Excel → Mark sent → Reconcile
 *
 * ACH (FCB salary .txt) is an optional branch after prepare when
 * ACH_EXPORT_ENABLED is on — never the default close path.
 *
 * Maps onto the close checklist overlay:
 *   prepare     → close "Prepare payments"
 *   worksheet   → close "Bank worksheet"
 *   sent / reconcile → payment-batch ops after the bank file step
 *                     (payslip "Release" on the close rail stays separate)
 */

import {
  isPayRunPosted,
  type PayRunLifecycleStatus,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";

export const PAY_RUN_DISBURSE_STEP_IDS = [
  "prepare",
  "worksheet",
  "sent",
  "reconcile",
] as const;

export type PayRunDisburseStepId = (typeof PAY_RUN_DISBURSE_STEP_IDS)[number];

export type PayRunDisburseStepState =
  | "complete"
  | "current"
  | "upcoming"
  | "blocked";

export type PayRunDisburseStep = {
  id: PayRunDisburseStepId;
  label: string;
  state: PayRunDisburseStepState;
  hint?: string;
  href?: string;
};

export type PayRunDisburseFlowInput = {
  payRunId: string;
  status: PayRunLifecycleStatus | string;
  paymentPrepared: boolean;
  /** True when a BANK export (Excel/CSV) or batch file/worksheet signal exists. */
  hasBankWorksheet: boolean;
  /** True when any payment batch is RELEASED or RECONCILED. */
  hasMarkedSent: boolean;
  /** True when any payment batch is RECONCILED, or the pay run is RECONCILED/CLOSED. */
  hasReconciled: boolean;
  /** Optional ACH branch availability (feature flag). */
  achExportEnabled: boolean;
  /** Preferred tracking batch for mark-sent / reconcile deep links. */
  activeBatchId?: string | null;
};

const STEP_LABEL: Record<PayRunDisburseStepId, string> = {
  prepare: "Prepare",
  worksheet: "Bank worksheet",
  sent: "Mark sent",
  reconcile: "Reconcile",
};

const WORKSHEET_BATCH_STATUSES = new Set([
  "GENERATED",
  "EXPORTED",
  "RELEASED",
  "RECONCILED",
]);

const SENT_BATCH_STATUSES = new Set(["RELEASED", "RECONCILED"]);

/** Batch statuses that count as “worksheet ready” for close/disburse signals. */
export function batchStatusCountsAsBankWorksheet(status: string): boolean {
  return WORKSHEET_BATCH_STATUSES.has(status);
}

/** Batch statuses that count as “marked sent to bank”. */
export function batchStatusCountsAsMarkedSent(status: string): boolean {
  return SENT_BATCH_STATUSES.has(status);
}

export function buildPayRunDisburseFlow(
  input: PayRunDisburseFlowInput,
): PayRunDisburseStep[] {
  const posted = isPayRunPosted(input.status);
  const prepareDone = posted && input.paymentPrepared;
  const worksheetDone = prepareDone && input.hasBankWorksheet;
  const sentDone = worksheetDone && input.hasMarkedSent;
  const reconcileDone =
    input.hasReconciled ||
    input.status === "RECONCILED" ||
    input.status === "CLOSED";

  const done: Record<PayRunDisburseStepId, boolean> = {
    prepare: prepareDone,
    worksheet: worksheetDone,
    sent: sentDone,
    reconcile: reconcileDone && sentDone,
  };

  // If the run is already reconciled/closed, force the whole disburse path complete.
  if (input.status === "RECONCILED" || input.status === "CLOSED") {
    for (const id of PAY_RUN_DISBURSE_STEP_IDS) {
      done[id] = true;
    }
  }

  let currentId: PayRunDisburseStepId | null = null;
  for (const id of PAY_RUN_DISBURSE_STEP_IDS) {
    if (!done[id]) {
      currentId = id;
      break;
    }
  }

  const paymentsHref = `/payroll/runs/${input.payRunId}/payments`;
  const batchHref = input.activeBatchId
    ? `${paymentsHref}/${input.activeBatchId}`
    : paymentsHref;
  const excelHref = `/payroll/runs/${input.payRunId}/bank-export-xlsx`;

  return PAY_RUN_DISBURSE_STEP_IDS.map((id) => {
    const complete = done[id];
    const state: PayRunDisburseStepState = complete
      ? "complete"
      : currentId === id
        ? "current"
        : "upcoming";

    let hint: string | undefined;
    let href: string | undefined;

    switch (id) {
      case "prepare":
        hint = complete
          ? "Payments prepared"
          : posted
            ? "Work out who is paid, where and how much"
            : "After the run is posted";
        href = posted ? paymentsHref : undefined;
        break;
      case "worksheet":
        hint = complete
          ? "Excel file downloaded"
          : prepareDone
            ? "Download the Excel file and pay on the bank's website"
            : "Prepare payments first";
        href = prepareDone ? excelHref : posted ? paymentsHref : undefined;
        break;
      case "sent":
        hint = complete
          ? "Confirmed sent to bank"
          : worksheetDone
            ? input.activeBatchId
              ? "Confirm once the bank has it"
              : "Create the bank record, then mark it sent"
            : "Download the Excel file first";
        href = worksheetDone ? batchHref : prepareDone ? paymentsHref : undefined;
        break;
      case "reconcile":
        hint = complete
          ? "Matched to the bank"
          : sentDone
            ? "Match the payments to the bank statement"
            : "After it is marked sent";
        href = sentDone || input.activeBatchId ? batchHref : paymentsHref;
        break;
      default:
        break;
    }

    return {
      id,
      label: STEP_LABEL[id],
      state,
      hint,
      href,
    };
  });
}

export function payRunDisburseNextAction(
  steps: PayRunDisburseStep[],
): { label: string; href?: string; stepId: PayRunDisburseStepId } | null {
  const current = steps.find((step) => step.state === "current");
  if (!current) {
    return null;
  }
  return {
    label: current.hint ?? current.label,
    href: current.href,
    stepId: current.id,
  };
}

/** Short ACH branch copy — never the primary path. */
export function payRunDisburseAchBranchHint(input: {
  achExportEnabled: boolean;
  paymentPrepared: boolean;
  payRunId: string;
}): { label: string; href?: string } | null {
  if (!input.achExportEnabled) {
    return null;
  }
  return {
    label: input.paymentPrepared
      ? "First Citizens file (optional)"
      : "First Citizens file: prepare payments first",
    href: input.paymentPrepared
      ? `/payroll/runs/${input.payRunId}/ach`
      : undefined,
  };
}
