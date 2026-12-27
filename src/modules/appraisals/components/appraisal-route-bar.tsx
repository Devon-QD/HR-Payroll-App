import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import type { RouteStep } from "@/src/modules/appraisals/lib/appraisal-route";

const SAID = { done: "done", now: "now", later: "later" } as const;

/** Top of an appraisal: the six steps, who does each, and which one it is on. */
export function AppraisalRouteBar({ steps }: { steps: RouteStep[] }) {
  return (
    <ol aria-label="Appraisal progress" data-testid="appraisal-route" className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-3 sm:p-5 xl:grid-cols-6">
      {steps.map((step, index) => (
        <li key={step.label} data-state={step.state} aria-current={step.state === "now" ? "step" : undefined} className="flex min-w-0 items-start gap-2.5 text-sm">
          <span
            aria-hidden
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
              step.state === "done" ? "border-success bg-success text-card" : step.state === "now" ? "border-primary text-primary ring-2 ring-primary/20" : "border-border text-muted-foreground",
            )}
          >
            {step.state === "done" ? <Check className="size-3.5" strokeWidth={3} /> : index + 1}
          </span>
          <span className="min-w-0">
            <span className={cn("block", step.state === "later" ? "text-muted-foreground" : "font-semibold text-heading")}>
              {step.label}
              <span className="sr-only"> ({SAID[step.state]})</span>
            </span>
            <span className="block text-xs text-muted-foreground">{step.who}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
