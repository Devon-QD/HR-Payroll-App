/**
 * Operator close narrative for a pay run.
 *
 * Steps are a UX overlay on the existing lifecycle — they do not invent
 * statuses. Mapping:
 *
 *   Calc / Exceptions / Approve  → DRAFT → APPROVED
 *   Post                         → POSTED (+)
 *   Prepare / Bank worksheet / Release → post-post ops (payments, exports, slips)
 *   Remit                              → statutory remittance after release;
 *                                        complete when period×agency ledger is
 *                                        paid/filed (not merely CLOSED)
 *
 * Bank worksheet is the primary disburse handoff (Excel / FCB manual worksheet).
 * ACH salary .txt is an optional branch — see pay-run-disburse-flow.ts.
 *
 * Hard close gates (prepare + bank sent/reconciled + slips released, or waive)
 * live in pay-run-close-policy.ts — this checklist is progress UI only.
 */

import {
  isPayRunPosted,
  type PayRunLifecycleStatus,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { remittanceKitHref } from "@/src/modules/payroll/lib/statutory-remittance-kit";

export const PAY_RUN_CLOSE_STEP_IDS = [
  "calc",
  "exceptions",
  "approve",
  "post",
  "prepare",
  "bank_file",
  "release",
  "remit",
] as const;

export type PayRunCloseStepId = (typeof PAY_RUN_CLOSE_STEP_IDS)[number];

export type PayRunCloseStepState = "complete" | "current" | "upcoming" | "blocked";

export type PayRunCloseStep = {
  id: PayRunCloseStepId;
  label: string;
  state: PayRunCloseStepState;
  hint?: string;
  href?: string;
};

export type PayRunCloseChecklistInput = {
  payRunId: string;
  status: PayRunLifecycleStatus | string;
  periodKey: string;
  hasRecalculated: boolean;
  exceptionCount: number;
  paymentPrepared: boolean;
  /** True when a bank/ACH file or bank export exists for this run. */
  hasBankFile: boolean;
  postedPayslipCount: number;
  unreleasedCount: number;
  releasePendingCount: number;
  /**
   * True when BIR/NIB/Health ledger entries for the period are paid/filed
   * (or zero due). Drives the remit step — independent of CLOSED.
   */
  remittanceComplete: boolean;
};

const STEP_LABEL: Record<PayRunCloseStepId, string> = {
  calc: "Calc",
  exceptions: "Exceptions",
  approve: "Approve",
  post: "Post",
  prepare: "Prepare payments",
  bank_file: "Bank worksheet",
  release: "Release",
  remit: "Remit",
};

function bankFileDone(input: PayRunCloseChecklistInput): boolean {
  return input.hasBankFile;
}

function releaseDone(input: PayRunCloseChecklistInput): boolean {
  if (!isPayRunPosted(input.status)) {
    return false;
  }
  if (input.postedPayslipCount === 0) {
    return true;
  }
  return input.unreleasedCount === 0 && input.releasePendingCount === 0;
}

function remitDone(input: PayRunCloseChecklistInput): boolean {
  return input.remittanceComplete;
}

/**
 * Build the close checklist rail. Exactly one step is `current` when the run
 * is still in progress; all complete when CLOSED.
 */
export function buildPayRunCloseChecklist(
  input: PayRunCloseChecklistInput,
): PayRunCloseStep[] {
  const posted = isPayRunPosted(input.status);
  const approved =
    input.status === "APPROVED" || posted;
  const calcDone =
    input.hasRecalculated || approved || posted;
  const exceptionsDone =
    approved || input.exceptionCount === 0;
  const prepareDone = posted && input.paymentPrepared;
  const bankDone = posted && bankFileDone(input);
  const releaseComplete = releaseDone(input);
  const remitComplete = remitDone(input);

  const done: Record<PayRunCloseStepId, boolean> = {
    calc: calcDone,
    exceptions: exceptionsDone && calcDone,
    approve: approved,
    post: posted,
    prepare: prepareDone,
    bank_file: bankDone,
    release: releaseComplete,
    remit: remitComplete,
  };

  // First incomplete step becomes current; earlier incomplete steps that were
  // skipped stay upcoming only after their prerequisites — exceptions can be
  // "current" while calc is still open if calc is done but flags remain.
  let currentId: PayRunCloseStepId | null = null;
  for (const id of PAY_RUN_CLOSE_STEP_IDS) {
    if (!done[id]) {
      currentId = id;
      break;
    }
  }

  const remittanceHref = remittanceKitHref(input.periodKey);
  const paymentsHref = `/payroll/runs/${input.payRunId}/payments`;
  const payslipsHref = `/payroll/runs/${input.payRunId}/payslips`;
  const excelHref = `/payroll/runs/${input.payRunId}/bank-export-xlsx`;

  return PAY_RUN_CLOSE_STEP_IDS.map((id) => {
    const complete = done[id];
    let state: PayRunCloseStepState;
    if (complete) {
      state = "complete";
    } else if (currentId === id) {
      state = "current";
    } else {
      state = "upcoming";
    }

    let hint: string | undefined;
    let href: string | undefined;

    switch (id) {
      case "calc":
        hint = complete
          ? "Paysheet calculated"
          : "Calculate all to refresh the draft paysheet";
        break;
      case "exceptions":
        hint =
          input.exceptionCount > 0
            ? `${input.exceptionCount} net variance flag${input.exceptionCount === 1 ? "" : "s"} to review`
            : complete
              ? "No material net variance"
              : "Review change digest before approve";
        break;
      case "approve":
        hint = complete
          ? "Paysheet approved"
          : "Approve locks figures for posting";
        break;
      case "post":
        hint = complete
          ? "Amounts frozen"
          : "Post freezes included payslips";
        break;
      case "prepare":
        hint = complete
          ? "Payments prepared"
          : posted
            ? "Prepare payment allocations"
            : "Available after post";
        href = posted ? paymentsHref : undefined;
        break;
      case "bank_file":
        hint = complete
          ? "Bank worksheet ready"
          : prepareDone
            ? "Download Excel for bank entry (ACH optional)"
            : "Prepare payments first";
        href = prepareDone ? excelHref : posted ? paymentsHref : undefined;
        break;
      case "release":
        hint = complete
          ? "Payslips released"
          : posted
            ? input.unreleasedCount > 0
              ? `${input.unreleasedCount} unreleased`
              : input.releasePendingCount > 0
                ? `${input.releasePendingCount} email pending`
                : "Release payslips to ESS"
            : "Available after post";
        href = posted ? payslipsHref : undefined;
        break;
      case "remit":
        hint = complete
          ? "BIR / NIB / Health paid & filed"
          : posted
            ? "Track remittance ledger (PAYE / NIS / Health)"
            : "Available after post";
        href = posted ? remittanceHref : undefined;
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

/** Short next-action copy for the attention strip — derived from the rail. */
export function payRunCloseNextAction(
  steps: PayRunCloseStep[],
): { label: string; href?: string } | null {
  const current = steps.find((step) => step.state === "current");
  if (!current) {
    return null;
  }
  return {
    label: current.hint ?? current.label,
    href: current.href,
  };
}
