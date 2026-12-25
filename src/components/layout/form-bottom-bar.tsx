import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The buttons of a long form, kept at the bottom of the screen so they are
 * always in reach. Put it last inside the <form>'s PageShell, whose cap on its
 * children (max-w-full) is lifted here so the bar reaches both edges.
 */
export function FormBottomBar({
  note,
  tone = "muted",
  children,
}: {
  /** What the form's state is, e.g. "You have unsaved changes". */
  note?: ReactNode;
  tone?: "muted" | "warning" | "destructive";
  children: ReactNode;
}) {
  return (
    <div
      data-slot="form-bottom-bar"
      className="sticky bottom-0 z-20 -mx-4 flex max-w-none! flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-6 md:px-6 lg:-mx-8 lg:px-8"
    >
      {note !== undefined ? (
        <span
          role="status"
          className={cn(
            "mr-auto min-w-0 text-sm max-sm:basis-full",
            tone === "muted" && "text-muted-foreground",
            tone === "warning" && "font-medium text-warning-ink",
            tone === "destructive" && "font-medium text-destructive",
          )}
        >
          {note}
        </span>
      ) : null}
      {children}
    </div>
  );
}
