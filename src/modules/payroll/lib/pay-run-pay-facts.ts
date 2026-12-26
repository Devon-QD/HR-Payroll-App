/**
 * What has happened to a pay run since it was posted: the bank, the payslips
 * and closing. The step row, the next step and the closing list all read
 * these facts, and what closing needs comes from pay-run-close-policy.ts, so
 * they can't disagree with the Close button.
 *
 * Client-safe: pure.
 */
import { evaluatePayRunCloseGates, type PayRunCloseGateId } from "@/src/modules/payroll/lib/pay-run-close-policy";

export type PayRunPayFacts = {
  /** Payments made ready from the posted payslips. */
  prepared: boolean;
  paymentCount: number;
  /** A bank file or worksheet was marked sent. */
  markedSent: boolean;
  sentBy: string | null;
  sentAt: string | null;
  postedCount: number;
  releasedCount: number;
  unreleasedCount: number;
  /** Payslip emails still going out. */
  emailsPending: number;
};

export type PayRunClosingItem = {
  id: "posted" | PayRunCloseGateId | "emails" | "matched";
  label: string;
  detail: string;
  done: boolean;
  /** Worth doing, but the run can be closed without it. */
  optional?: boolean;
};

const count = (value: number, one: string, many = `${one}s`) => `${value} ${value === 1 ? one : many}`;
const isMatched = (status: string) => status === "RECONCILED";

function gatesOf(status: string, facts: PayRunPayFacts) {
  const { gates } = evaluatePayRunCloseGates({
    status,
    paymentPrepared: facts.prepared,
    disburseSentOrReconciled: facts.markedSent,
    postedPayslipCount: facts.postedCount,
    unreleasedCount: facts.unreleasedCount,
    releasePendingCount: facts.emailsPending,
  });
  return Object.fromEntries(gates.map((gate) => [gate.id, gate.satisfied])) as Record<PayRunCloseGateId, boolean>;
}

/** Whether the bank step and the payslip step are finished. */
export function payRunPayDone(status: string, facts: PayRunPayFacts): { bank: boolean; released: boolean } {
  // A run can be closed with a step left out (with a reason), so a closed run
  // shows what really happened, not what closing would have needed.
  if (status === "CLOSED") return { bank: facts.markedSent, released: facts.unreleasedCount === 0 };
  const gates = gatesOf(status, facts);
  // Released is released: emails still going out are their own line.
  return { bank: gates.payments_prepared && gates.disburse_sent_or_reconciled, released: facts.unreleasedCount === 0 };
}

/** "0 of 12 released". */
export function releaseText(facts: PayRunPayFacts): string {
  if (facts.postedCount === 0) return "No payslips to release";
  return `${facts.releasedCount} of ${facts.postedCount} released`;
}

/** "2 emails still going out", or null when none are waiting. */
export function emailsText(facts: PayRunPayFacts): string | null {
  return facts.emailsPending > 0 ? `${count(facts.emailsPending, "email")} still going out` : null;
}

/** "Before this run can be closed": every line, done or not. */
export function payRunClosingList(status: string, facts: PayRunPayFacts): PayRunClosingItem[] {
  const gates = gatesOf(status, facts);
  return [
    { id: "posted", label: "Payslips posted", detail: count(facts.postedCount, "payslip"), done: true },
    {
      id: "payments_prepared",
      label: "Payments prepared",
      detail: gates.payments_prepared ? count(facts.paymentCount, "payment") : "Not prepared yet",
      done: gates.payments_prepared,
    },
    {
      id: "disburse_sent_or_reconciled",
      label: "Sent to the bank",
      detail: facts.markedSent ? "Marked sent" : gates.disburse_sent_or_reconciled ? "Matched to the bank" : "Not marked yet",
      done: gates.disburse_sent_or_reconciled,
    },
    { id: "payslips_released", label: "Payslips released", detail: releaseText(facts), done: facts.unreleasedCount === 0 },
    ...(facts.emailsPending > 0
      ? [{ id: "emails" as const, label: "Payslip emails sent", detail: `${emailsText(facts)}. People can already see their payslip in the app.`, done: false }]
      : []),
    {
      id: "matched",
      label: "Bank payments matched",
      detail: isMatched(status)
        ? "Matched to the bank statement"
        : "Best done first, when the payments show on the statement. The run can be closed without it.",
      done: isMatched(status),
      optional: true,
    },
  ];
}
