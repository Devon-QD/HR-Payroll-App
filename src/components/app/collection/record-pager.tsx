"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

import type { ListReturnContext } from "./list-context";

const PAGER_BUTTON =
  "inline-flex size-8 items-center justify-center rounded-none text-muted-foreground transition-colors duration-hover hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none";

/**
 * Previous / next record within the list the record was opened from
 * (§13.4). Lives in the app header beside the breadcrumbs, so every record
 * page gets it without its own markup. Hidden when there is no list context.
 */
export function RecordPager({
  context,
  className,
}: {
  context: ListReturnContext | null;
  className?: string;
}) {
  if (!context || !context.recordPath || context.count < 2) return null;

  return (
    <nav
      aria-label="Records in list"
      className={cn("flex shrink-0 items-center gap-0.5", className)}
    >
      {context.previousHref ? (
        <Link
          href={context.previousHref}
          className={PAGER_BUTTON}
          aria-label="Previous record"
          title="Previous record"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
      ) : (
        <span className={cn(PAGER_BUTTON, "opacity-40")} aria-hidden>
          <ChevronLeft className="size-4" />
        </span>
      )}
      <span className="hidden min-w-12 text-center text-xs tabular-nums text-muted-foreground md:inline">
        {context.position} of {context.count}
      </span>
      {context.nextHref ? (
        <Link
          href={context.nextHref}
          className={PAGER_BUTTON}
          aria-label="Next record"
          title="Next record"
        >
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : (
        <span className={cn(PAGER_BUTTON, "opacity-40")} aria-hidden>
          <ChevronRight className="size-4" />
        </span>
      )}
    </nav>
  );
}
