import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export const SIMULATION_LABEL = "Payroll Simulation — For Reference Purposes";

export function Row({
  label,
  value,
  strong,
  hint,
}: {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  hint?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 py-1.5 text-sm",
        strong && "border-t border-border pt-2 font-semibold text-heading",
      )}
    >
      <dt className="min-w-0">
        {label}
        {hint ? (
          <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
        ) : null}
      </dt>
      <dd className="shrink-0 text-right tabular-nums">{value}</dd>
    </div>
  );
}

export function Disclosure({
  title,
  children,
  open,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="group border-t border-border/70" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md py-2.5 text-sm font-medium text-heading outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        {title}
      </summary>
      <div className="pb-4 pl-5.5">{children}</div>
    </details>
  );
}
