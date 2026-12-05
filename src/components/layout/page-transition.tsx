"use client";

import { ViewTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { pageTransitionKey } from "@/src/components/layout/page-transition-key";

/**
 * Page changes cross-fade: the old page fades out quickly while the new one
 * fades in and rises a few pixels (browser View Transitions, driven by the
 * route change; see the nx-page-* rules in globals.css). The header and
 * sidebar stay still. Refreshes and form results don't animate.
 *
 * Tabs inside one record share a key (pageTransitionKey), so the record
 * header stays put and only its body cross-fades (RecordBodyTransition).
 * Browsers without View Transitions just swap pages, as before; reduced
 * motion turns all of it off.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";

  return (
    <ViewTransition key={pageTransitionKey(pathname)} enter="nx-page-enter" exit="nx-page-exit" update="none" default="none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </ViewTransition>
  );
}

/** The record body's own cross-fade: replays on every tab change. */
export function RecordBodyTransition({
  children,
  className,
  slot,
}: {
  children: ReactNode;
  className?: string;
  slot?: string;
}) {
  const pathname = usePathname() ?? "/";

  return (
    <ViewTransition key={pathname} enter="nx-tab-enter" exit="nx-tab-exit" update="none" default="none">
      <div data-slot={slot} className={cn(className)}>
        {children}
      </div>
    </ViewTransition>
  );
}
