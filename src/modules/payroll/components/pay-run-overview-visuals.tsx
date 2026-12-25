import type { CSSProperties } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDisplayDateTime } from "@/src/lib/format";
import type { DidStep } from "@/src/lib/who-did-what";

/*
 * The five steps of a pay run, with who did each one, on every pay run tab.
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

/** The five steps of a pay run, in order, with who did each one. */
export function payRunProgressSteps(input: ProgressInput): ProgressStep[] {
  const matched = input.status === "RECONCILED" || input.status === "CLOSED";
  const posted = Boolean(input.postedAt) || matched || input.status === "POSTED";
  const approved =
    Boolean(input.approvedAt) || posted || input.status === "APPROVED";
  const checked = approved || input.toCheck === 0;
  const done = [true, checked, approved, posted, matched];
  const firstOpen = done.indexOf(false);
  const state = (index: number): StepState =>
    done[index] ? "done" : index === firstOpen ? "current" : "todo";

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

  return [
    { key: "created", label: "Calculated", state: state(0), detail: created.text, name: created.name },
    { key: "check", label: "Check problems", state: state(1), detail: checkText, name: null },
    {
      key: "approved",
      label: "Approve",
      state: state(2),
      detail: approvedText?.text ?? "Not approved yet",
      name: approvedText?.name ?? null,
    },
    {
      key: "posted",
      label: "Post",
      state: state(3),
      detail: postedText?.text ?? "Not posted yet",
      name: postedText?.name ?? null,
    },
    {
      key: "matched",
      label: "Pay and release",
      state: state(4),
      detail: matched ? "Payments matched to the bank" : "Bank file, then payslips",
      name: null,
    },
  ];
}

/**
 * Progress across the top of a pay run: one numbered circle per step.
 * Finished circles stay still; the next one glows.
 */
export function PayRunProgress({
  className,
  ...input
}: ProgressInput & { className?: string }) {
  const steps = payRunProgressSteps(input);
  return (
    <ol
      aria-label="Pay run progress"
      data-testid="who-did-what"
      className={cn(
        "grid gap-4 rounded-xl border border-border bg-card p-4 lg:grid-cols-5",
        className,
      )}
    >
      {steps.map((step, index) => {
        return (
          <li
            key={step.key}
            className="flex min-w-0 items-start gap-2.5"
            aria-current={step.state === "current" ? "step" : undefined}
            data-state={step.state}
          >
              <span
                data-state={
                  step.state === "done"
                    ? "complete"
                    : step.state === "current"
                      ? "current"
                      : "upcoming"
                }
                data-tone="primary"
                style={{ "--i": index } as CSSProperties}
                className={cn(
                  "nx-step-dot flex size-6 shrink-0 items-center justify-center rounded-full border",
                  step.state === "done" &&
                    "border-success/50 bg-success/15 text-success",
                  step.state === "current" &&
                    "border-primary/60 bg-primary/10 text-primary",
                  step.state === "todo" &&
                    "border-border bg-muted/40 text-muted-foreground",
                )}
                aria-hidden
              >
                {step.state === "done" ? (
                  <Check className="size-3.5" strokeWidth={2.5} />
                ) : (
                  <span className="text-xs font-semibold">{index + 1}</span>
                )}
              </span>
            <span className="min-w-0">
              <span
                className={cn(
                  "block text-sm font-semibold leading-tight",
                  step.state === "done" && "text-heading",
                  step.state === "current" && "text-primary",
                  step.state === "todo" && "text-muted-foreground",
                )}
              >
                {step.label}
                <span className="sr-only">
                  {step.state === "done"
                    ? " (done)"
                    : step.state === "current"
                      ? " (next)"
                      : " (later)"}
                </span>
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {step.detail}
                {step.name ? (
                  <span className="font-medium text-foreground">
                    {step.name}
                  </span>
                ) : null}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
