"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { pageTransitionKey } from "@/src/components/layout/page-transition-key";
import { UI_MOTION } from "@/src/config/ui-typography";

/**
 * Soft enter animation on route change, without affecting the sticky shell.
 * Tabs inside one record share a key (pageTransitionKey), so the record
 * header stays still and only its body animates (RecordBodyTransition).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";

  return (
    <div
      key={pageTransitionKey(pathname)}
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col",
        UI_MOTION.pageEnter,
      )}
    >
      {children}
    </div>
  );
}

/** The record body's own enter animation: replays on every tab change. */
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
    <div key={pathname} data-slot={slot} className={cn(UI_MOTION.pageEnter, className)}>
      {children}
    </div>
  );
}
