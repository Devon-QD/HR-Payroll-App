import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { PAY_RUN_STEP_COUNT, type PayRunNextStep } from "@/src/modules/payroll/lib/pay-run-next-step";

/** What to do next on a pay run, the button for it, and the seven steps under it. */
export function PayRunNextStepCard({
  header,
  next,
  actions,
  progress,
  className,
}: {
  /** Which run it is, when the page is not about one run. */
  header?: ReactNode;
  next: PayRunNextStep;
  actions?: ReactNode;
  progress: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label="Next step"
      data-testid="pay-run-next-step"
      data-kind={next.kind}
      className={cn("overflow-hidden rounded-xl border border-border bg-card", className)}
    >
      {header ? <div className="border-b border-border px-4 py-3 sm:px-5">{header}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-5">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs text-muted-foreground">
            {next.kind === "done" ? `All ${PAY_RUN_STEP_COUNT} steps done` : `Next step · ${next.step} of ${PAY_RUN_STEP_COUNT}`}
          </p>
          <p className="mt-0.5 text-lg font-semibold leading-snug text-heading">{next.title}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{next.detail}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>a]:w-full max-sm:[&>button]:w-full">{actions}</div> : null}
      </div>
      <div className="border-t border-border">{progress}</div>
    </section>
  );
}
