"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { pageTransitionKey } from "@/src/components/layout/page-transition-key";
import { useAppIsOpen } from "@/src/components/layout/quick-page-loading";

/** True once the key has changed: a full page load does not fade, a page change does. */
function useMoved(key: string): boolean {
  const [seen, setSeen] = useState({ key, moved: false });
  if (seen.key === key) return seen.moved;
  setSeen({ key, moved: true });
  return true;
}

/**
 * Page changes fade in lightly (nx-page-enter in globals.css). The header and
 * sidebar stay still. Refreshes and form results don't animate.
 *
 * A plain CSS animation on purpose. A browser View Transition here faded the
 * loading screen in, and React holds back the finished page until a running
 * View Transition ends, so every page change waited about a quarter of a
 * second after the server had answered.
 *
 * Tabs inside one record share a key (pageTransitionKey), so the record
 * header stays put and only its body fades (RecordBodyTransition). Reduced
 * motion turns all of it off.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const key = pageTransitionKey(usePathname() ?? "/");
  const moved = useMoved(key);
  useAppIsOpen();

  return (
    <div key={key} data-slot="page-transition" className={cn("flex min-h-0 min-w-0 flex-1 flex-col", moved && "nx-page-enter")}>
      {children}
    </div>
  );
}

/** The record body's own fade: replays on every tab change. */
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
  const moved = useMoved(pathname);

  return (
    <div key={pathname} data-slot={slot} className={cn(className, moved && "nx-page-enter")}>
      {children}
    </div>
  );
}
