import type { CSSProperties } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDateTime } from "@/src/lib/format";
import type { DidStep } from "@/src/lib/who-did-what";
import { payRunPayDone, releaseText, type PayRunPayFacts } from "@/src/modules/payroll/lib/pay-run-pay-facts";

/*
 * The seven steps of a pay run, with who did each one, on every pay run tab.
 */

type ProgressInput = {
  status: string;
  createdAt: string;
  approvedAt: string | null;
  postedAt: string | null;
  people: readonly DidStep[];
  /**
   * Kinds of problem still to look at. Only the overview works them out;
   * other tabs leave it out and point there.
   */
  toCheck?: number;
  /** "Maya Chen or Ben Ali", while it waits for approval. */
  approvers?: string | null;
  /** The bank and the payslips, once posted. */
  pay?: PayRunPayFacts | null;
};

type StepState = "done" | "current" | "todo";

type ProgressStep = {
  key: string;
  label: string;
  state: StepState;
  /** "Approved by Jane · 3 Dec 2026, 10:12", or what is still waiting. */
  detail: string;
  name: string | null;
};

function stepDetail(
  action: string,
  people: readonly DidStep[],
  fallbackAt: string | null,
): { text: string; name: string | null } {
  const step = people.find((p) => p.action === action);
  const at = step?.at ?? fallbackAt;
  const when = at ? ` · ${formatDisplayDateTime(at)}` : "";
  if (step?.name) return { text: `${action} by `, name: `${step.name}${when}` };
  return { text: `${action} (name not recorded)${when}`, name: null };
}

/** The seven steps of a pay run, in order, with who did each one. */
export function payRunProgressSteps(input: ProgressInput): ProgressStep[] {
  const closed = input.status === "CLOSED";
  const posted = Boolean(input.postedAt) || closed || input.status === "RECONCILED" || input.status === "POSTED";
  const approved =
    Boolean(input.approvedAt) || posted || input.status === "APPROVED";
  const checked = approved || input.toCheck === 0;
  const pay = posted ? (input.pay ?? null) : null;
  const paid = pay ? payRunPayDone(input.status, pay) : { bank: closed, released: closed };
  const done = [true, checked, approved, posted, paid.bank, paid.released, closed];
  const firstOpen = done.indexOf(false);
  const state = (index: number): StepState =>
    // A closed run waits for nothing, even if it was closed with a step left out.
    done[index] ? "done" : index === firstOpen && !closed ? "current" : "todo";

  const created = stepDetail("Created", input.people, input.createdAt);
  const approvedText = approved
    ? stepDetail("Approved", input.people, input.approvedAt)
    : null;
  const postedText = posted
    ? stepDetail("Posted", input.people, input.postedAt)
    : null;
  const checkText = approved
    ? "Done before approval"
    : input.toCheck == null
      ? "Listed on Overview"
      : input.toCheck === 0
        ? "Nothing to check"
        : `${input.toCheck} ${input.toCheck === 1 ? "thing" : "things"} to look at`;

  const sentWhen = pay?.sentAt ? ` · ${formatDisplayDateTime(pay.sentAt)}` : "";
  const bank: { text: string; name: string | null } = !posted
    ? { text: "After posting", name: null }
    : pay?.markedSent
      ? pay.sentBy
        ? { text: "Sent by ", name: `${pay.sentBy}${sentWhen}` }
        : { text: `Sent${sentWhen}`, name: null }
      : closed
        ? { text: "Not marked sent", name: null }
        : paid.bank
          ? { text: "Matched to the bank", name: null }
          : pay?.prepared
            ? { text: `${pay.paymentCount} ${pay.paymentCount === 1 ? "payment" : "payments"} ready`, name: null }
            : { text: "Payments not prepared yet", name: null };

  return [
    { key: "created", label: "Calculated", state: state(0), detail: created.text, name: created.name },
    { key: "check", label: "Check problems", state: state(1), detail: checkText, name: null },
    {
      key: "approved",
      label: "Approve",
      state: state(2),
      detail: approvedText?.text ?? input.approvers ?? "Not approved yet",
      name: approvedText?.name ?? null,
    },
    {
      key: "posted",
      label: "Post",
      state: state(3),
      detail: postedText?.text ?? "Not posted yet",
      name: postedText?.name ?? null,
    },
    { key: "bank", label: "Send to bank", state: state(4), detail: bank.text, name: bank.name },
    {
      key: "released",
      label: "Release payslips",
      state: state(5),
      detail: pay ? releaseText(pay) : posted ? "On the Payslips tab" : "After the bank step",
      name: null,
    },
    { key: "closed", label: "Close", state: state(6), detail: closed ? "Closed" : "When the rest is done", name: null },
  ];
}

/**
 * Progress across a pay run: one numbered circle per step, joined by a line
 * that is filled in up to where the run has got to. Finished circles stay
 * still; the next one glows. On a phone the steps stand under each other.
 */
export function PayRunProgress({
  className,
  plain = false,
  ...input
}: ProgressInput & { className?: string; /** Inside another card: no border of its own. */ plain?: boolean }) {
  const steps = payRunProgressSteps(input);
  return (
    <ol
      aria-label="Pay run progress"
      data-testid="who-did-what"
      className={cn(
        "grid gap-3 px-4 py-4 sm:px-5 lg:grid-cols-7 lg:gap-0",
        !plain && "rounded-xl border border-border bg-card",
        className,
      )}
    >
      {steps.map((step, index) => (
        <li
          key={step.key}
          className="flex min-w-0 items-start gap-2.5 lg:flex-col lg:gap-2"
          aria-current={step.state === "current" ? "step" : undefined}
          data-state={step.state}
        >
          <span className="flex items-center self-start lg:w-full lg:self-auto" aria-hidden>
            <span
              data-state={step.state === "done" ? "complete" : step.state === "current" ? "current" : "upcoming"}
              data-tone="primary"
              style={{ "--i": index } as CSSProperties}
              className={cn(
                "nx-step-dot flex size-6 shrink-0 items-center justify-center rounded-full border-2 bg-card",
                step.state === "done" && "border-success bg-success text-card",
                step.state === "current" && "border-primary text-primary",
                step.state === "todo" && "border-border-strong text-muted-foreground",
              )}
            >
              {step.state === "done" ? (
                <Check className="size-3.5" strokeWidth={2.5} />
              ) : (
                <span className="text-xs font-semibold">{index + 1}</span>
              )}
            </span>
            {index < steps.length - 1 ? (
              <span className={cn("mx-1 hidden h-0.5 flex-1 rounded-full lg:block", step.state === "done" ? "bg-success" : "bg-border")} />
            ) : null}
          </span>
          <span className="min-w-0 lg:pr-3">
            <span className={cn("block text-sm font-semibold leading-tight", step.state === "todo" ? "text-muted-foreground" : "text-heading")}>
              {step.label}
              <span className="sr-only">
                {step.state === "done" ? " (done)" : step.state === "current" ? " (next)" : input.status === "CLOSED" ? " (not done)" : " (later)"}
              </span>
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {step.detail}
              {step.name ? <span className="font-medium text-foreground">{step.name}</span> : null}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
