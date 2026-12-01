import type { ReactNode } from "react";
import { CircleHelp } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Collapsed "How this works" note. Keeps long instructions available without
 * putting paragraphs of grey text in front of every user on every visit.
 */
export function HelpHint({
  children,
  label = "How this works",
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <details className={cn("group text-sm", className)}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <CircleHelp className="size-4" aria-hidden />
        {label}
      </summary>
      <div className="mt-2 max-w-prose rounded-lg border bg-muted/40 px-3 py-2 text-muted-foreground">
        {children}
      </div>
    </details>
  );
}
