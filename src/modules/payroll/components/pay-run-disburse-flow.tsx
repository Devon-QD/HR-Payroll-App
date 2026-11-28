"use client";

import Link from "next/link";
import { Check, Circle, Landmark } from "lucide-react";

import {
  HubAttentionStrip,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { cn } from "@/lib/utils";
import { UI_MOTION } from "@/src/config/ui-typography";
import type { PayRunDisburseStep } from "@/src/modules/payroll/lib/pay-run-disburse-flow";
import {
  payRunDisburseAchBranchHint,
  payRunDisburseNextAction,
} from "@/src/modules/payroll/lib/pay-run-disburse-flow";

export function PayRunDisburseFlowRail({
  steps,
  achExportEnabled,
  paymentPrepared,
  payRunId,
}: {
  steps: PayRunDisburseStep[];
  achExportEnabled: boolean;
  paymentPrepared: boolean;
  payRunId: string;
}) {
  const next = payRunDisburseNextAction(steps);
  const achBranch = payRunDisburseAchBranchHint({
    achExportEnabled,
    paymentPrepared,
    payRunId,
  });

  return (
    <HubPanel className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading>Disburse</SectionHeading>
        {next ? (
          <p className="text-xs text-muted-foreground">
            Next:{" "}
            {next.href ? (
              <Link
                href={next.href}
                className="font-medium text-foreground underline underline-offset-2"
              >
                {next.label}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{next.label}</span>
            )}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Disburse complete</p>
        )}
      </div>
      <ol
        className={cn(
          "mt-4 flex flex-wrap items-stretch gap-1 sm:gap-0",
          UI_MOTION.pageEnter,
        )}
        aria-label="Pay run disburse flow"
      >
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          const content = (
            <>
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.625rem]",
                  step.state === "complete" &&
                    "border-success/50 bg-success/15 text-success",
                  step.state === "current" &&
                    "border-warning/60 bg-warning/15 text-warning-foreground dark:text-warning",
                  step.state === "upcoming" &&
                    "border-border/80 bg-muted/40 text-muted-foreground",
                )}
                aria-hidden
              >
                {step.state === "complete" ? (
                  <Check className="size-3" strokeWidth={2.5} />
                ) : step.state === "current" ? (
                  <Circle className="size-2 fill-current" />
                ) : (
                  <span className="size-1.5 rounded-full bg-current opacity-40" />
                )}
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    "block text-xs font-medium leading-tight",
                    step.state === "current"
                      ? "text-foreground"
                      : step.state === "complete"
                        ? "text-foreground/80"
                        : "text-muted-foreground",
                  )}
                >
                  {step.label}
                </span>
                {step.state === "current" && step.hint ? (
                  <span className="mt-0.5 block max-w-[10rem] truncate text-[0.6875rem] text-muted-foreground">
                    {step.hint}
                  </span>
                ) : null}
              </span>
            </>
          );

          return (
            <li
              key={step.id}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-1.5",
                !isLast && "sm:pr-1",
              )}
            >
              {step.href && step.state !== "upcoming" ? (
                <Link
                  href={step.href}
                  className={cn(
                    "flex min-w-0 items-start gap-1.5 rounded-md px-1 py-0.5 transition-colors hover:bg-muted/50",
                    step.state === "current" && "bg-warning/5",
                  )}
                  title={step.hint}
                >
                  {content}
                </Link>
              ) : (
                <div
                  className={cn(
                    "flex min-w-0 items-start gap-1.5 px-1 py-0.5",
                    step.state === "current" && "rounded-md bg-warning/5",
                  )}
                  title={step.hint}
                >
                  {content}
                </div>
              )}
              {!isLast ? (
                <span
                  className={cn(
                    "mx-0.5 hidden h-px min-w-[0.5rem] flex-1 sm:block",
                    step.state === "complete" ? "bg-success/40" : "bg-border/70",
                  )}
                  aria-hidden
                />
              ) : null}
            </li>
          );
        })}
      </ol>

      {achBranch ? (
        <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Landmark className="size-3.5 shrink-0" aria-hidden />
          {achBranch.href ? (
            <Link
              href={achBranch.href}
              className="underline underline-offset-2"
            >
              {achBranch.label}
            </Link>
          ) : (
            <span>{achBranch.label}</span>
          )}
          <span>· not required for bank-website entry</span>
        </p>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Primary path: Excel worksheet → enter on the bank website → mark
          sent → reconcile. ACH stays off until a bank confirms a file layout.
        </p>
      )}
    </HubPanel>
  );
}

export function PayRunDisburseNextStrip({
  steps,
}: {
  steps: PayRunDisburseStep[];
}) {
  const next = payRunDisburseNextAction(steps);
  if (!next) {
    return null;
  }

  return (
    <HubAttentionStrip className="mb-4">
      Next:{" "}
      {next.href ? (
        <Link
          href={next.href}
          className="font-medium underline underline-offset-2"
        >
          {next.label}
        </Link>
      ) : (
        next.label
      )}
    </HubAttentionStrip>
  );
}
