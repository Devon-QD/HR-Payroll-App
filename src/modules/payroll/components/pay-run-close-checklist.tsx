"use client";

import Link from "@/src/components/app/link";
import type { CSSProperties } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Circle,
  ExternalLink,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  HubAttentionStrip,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { cn } from "@/lib/utils";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import type { PayRunChangeDigest } from "@/src/modules/payroll/lib/pay-run-change-digest";
import { payRunChangeDigestHasSignal } from "@/src/modules/payroll/lib/pay-run-change-digest";
import type { PayRunCloseStep } from "@/src/modules/payroll/lib/pay-run-close-checklist";
import { payRunCloseNextAction } from "@/src/modules/payroll/lib/pay-run-close-checklist";
import type { PayVarianceFlag } from "@/src/modules/payroll/lib/pay-variance";

function reasonLabel(reason: PayVarianceFlag["reason"]) {
  switch (reason) {
    case "NEW":
      return "New pay";
    case "ABSOLUTE":
      return "Large change";
    case "RELATIVE":
      return "Large % change";
    default:
      return reason;
  }
}

export function PayRunCloseStatusRail({
  steps,
}: {
  steps: PayRunCloseStep[];
}) {
  const next = payRunCloseNextAction(steps);

  return (
    <HubPanel className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading>Close checklist</SectionHeading>
        {next ? (
          next.href ? (
            // The next step is the main thing to do here — make it a button.
            <Button size="sm" nativeButton={false} render={<Link href={next.href} />}>
              Next: {next.label}
              <ArrowRight aria-hidden />
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              Next: <span className="font-medium text-foreground">{next.label}</span>
            </p>
          )
        ) : (
          <p className="text-sm font-medium text-health-on-track">Run close complete</p>
        )}
      </div>
      <ol
        className={cn(
          "mt-4 flex flex-wrap items-stretch gap-1 sm:gap-0",
          UI_MOTION.pageEnter,
        )}
        aria-label="Pay run close checklist"
      >
        {steps.map((step, index) => {
          const isLast = index === steps.length - 1;
          const content = (
            <>
              <span
                data-state={step.state}
                style={{ "--i": index } as CSSProperties}
                className={cn(
                  "nx-step-dot flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.625rem]",
                  step.state === "complete" &&
                    "border-success/50 bg-success/15 text-success",
                  step.state === "current" &&
                    "border-warning/60 bg-warning/15 text-warning-foreground",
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
                  <span className="mt-0.5 block max-w-[9.5rem] truncate text-xs text-muted-foreground">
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
    </HubPanel>
  );
}

export function PayRunCloseNextStrip({
  steps,
}: {
  steps: PayRunCloseStep[];
}) {
  const next = payRunCloseNextAction(steps);
  if (!next) {
    return null;
  }

  return (
    <HubAttentionStrip className="mt-3">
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

export function PayRunChangeDigestPanel({
  digest,
  flags,
  currency,
  showVarianceDetail = true,
}: {
  digest: PayRunChangeDigest;
  flags: PayVarianceFlag[];
  currency: string;
  /** When false, only the category rollup is shown (variance list elsewhere). */
  showVarianceDetail?: boolean;
}) {
  if (!payRunChangeDigestHasSignal(digest) && flags.length === 0) {
    return (
      <section className="mt-10">
        <div className="mb-2 flex items-center gap-2">
          <Check className="size-4 text-success" />
          <SectionHeading>Change digest</SectionHeading>
        </div>
        <p className="text-sm text-muted-foreground">
          No material net variance or notable leave / OT / bonus / override
          changes vs prior signals on this sheet.
        </p>
      </section>
    );
  }

  return (
    <section className="mt-10">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <AlertTriangle className="size-4 text-warning-foreground" />
        <SectionHeading>Change &amp; exception digest</SectionHeading>
        {digest.netVarianceCount > 0 ? (
          <Badge variant="warning">
            {digest.netVarianceCount} net variance
          </Badge>
        ) : null}
        {digest.newPayeeCount > 0 ? (
          <Badge variant="outline">{digest.newPayeeCount} new</Badge>
        ) : null}
        {digest.excludedCount > 0 ? (
          <Badge variant="outline">{digest.excludedCount} excluded</Badge>
        ) : null}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border/70 bg-muted/15 px-3 py-2.5">
          <p className={UI_TYPOGRAPHY.metaLabel}>Net variance total</p>
          <div className="mt-1 inline-flex items-baseline gap-0.5">
            {digest.netVarianceTotalDelta > 0 ? (
              <span className="text-sm tabular-nums">+</span>
            ) : null}
            <MoneyAmount
              value={digest.netVarianceTotalDelta}
              currency={currency}
              size="card"
            />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Across {digest.netVarianceCount} flagged payee
            {digest.netVarianceCount === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-lg border border-border/70 bg-muted/15 px-3 py-2.5 sm:col-span-2">
          <p className={UI_TYPOGRAPHY.metaLabel}>What changed</p>
          {digest.categories.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Variance only — no leave / OT / bonus / override / readiness
              signals on included slips.
            </p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {digest.categories.map((category) => (
                <li key={category.key}>
                  <Badge variant="outline">
                    {category.label}
                    <span className="ml-1 tabular-nums text-muted-foreground">
                      {category.employeeCount}
                    </span>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {digest.categories.length > 0 ? (
        <div className="mb-4 divide-y divide-border/60 rounded-lg border border-border/70">
          {digest.categories.map((category) => (
            <div key={category.key} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{category.label}</p>
                <span className="text-xs text-muted-foreground">
                  {category.employeeCount} employee
                  {category.employeeCount === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="mt-1.5 space-y-0.5">
                {category.examples.map((example) => (
                  <li
                    key={`${category.key}-${example.employeeId}-${example.detail}`}
                    className="text-xs text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">
                      {example.employeeName}
                    </span>
                    {" — "}
                    {example.detail}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {showVarianceDetail && flags.length > 0 ? (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            Net pay changed materially vs each employee&apos;s last posted
            period. Review before approving — add context in the approval note.
          </p>
          <div className="divide-y divide-border/70 rounded-lg border border-warning/40 bg-warning/10">
            {flags.map((flag) => (
              <div
                key={flag.employeeId}
                className="grid gap-2 px-4 py-3 text-sm md:grid-cols-[1fr_7rem_7rem_7rem_auto]"
              >
                <p className="font-medium">{flag.employeeName}</p>
                <div>
                  <p className="text-xs text-muted-foreground">Prior net</p>
                  <div className="mt-0.5">
                    <MoneyAmount
                      value={flag.priorNet}
                      currency={currency}
                      size="sm"
                    />
                  </div>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Current net</p>
                  <div className="mt-0.5">
                    <MoneyAmount
                      value={flag.currentNet}
                      currency={currency}
                      size="sm"
                    />
                  </div>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Delta</p>
                  <div className="mt-0.5 inline-flex items-baseline gap-0.5 font-medium">
                    {flag.deltaNet >= 0 ? (
                      <span className="text-sm tabular-nums">+</span>
                    ) : null}
                    <MoneyAmount
                      value={flag.deltaNet}
                      currency={currency}
                      size="sm"
                    />
                  </div>
                </div>
                <div className="flex items-center md:justify-end">
                  <Badge variant="warning">{reasonLabel(flag.reason)}</Badge>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {digest.softWarningEmployeeCount > 0 ? (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
          <ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden />
          Soft warnings do not block approval — fix from employee payroll setup
          when practical.
        </p>
      ) : null}
    </section>
  );
}
