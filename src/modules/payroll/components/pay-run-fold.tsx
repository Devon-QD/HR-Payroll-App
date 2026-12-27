import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Extra detail on a pay run: one line with the gist, opened when wanted. */
export function PayRunFold({ title, hint, open = false, id, testId, children }: {
  title: ReactNode;
  /** The gist, so most people never need to open it. */
  hint?: ReactNode;
  open?: boolean;
  id?: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <details id={id} open={open} data-testid={testId} className="group/fold scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card">
      <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3 outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="text-base font-semibold text-heading">{title}</span>
        {hint ? <span className="min-w-0 text-sm text-muted-foreground sm:flex-1 sm:text-right">{hint}</span> : null}
        <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open/fold:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="border-t border-border">{children}</div>
    </details>
  );
}
