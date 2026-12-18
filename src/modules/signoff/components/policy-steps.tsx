import { cn } from "@/lib/utils";

/** Numbered steps, the same for the reader and for HR's preview. */
export function PolicySteps({ steps, className }: { steps: string[]; className?: string }) {
  if (steps.length === 1) return <p className={cn("text-sm", className)}>{steps[0]}</p>;
  return (
    <ol className={cn("space-y-2", className)} data-testid="policy-steps">
      {steps.map((step, i) => (
        <li key={i} className="flex items-start gap-2.5 text-sm">
          <span aria-hidden className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
            {i + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
