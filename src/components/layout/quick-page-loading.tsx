"use client";

import { use, useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { createLoadingDelay } from "@/src/components/layout/loading-delay";

const loadingDelay = createLoadingDelay();
let appIsOpen = false;

/** From now on there is an old page to keep up while the next one loads. */
export function useAppIsOpen(): void {
  useEffect(() => {
    appIsOpen = true;
  }, []);
}

/**
 * Holds a loading screen back for a moment. Once React has drawn one it keeps
 * it up for at least 300 ms, so a page the server answered in 30 ms still took
 * a third of a second. Quick pages now replace the old page directly; slow
 * ones show the loading screen as before. The first load shows it at once.
 */
export function QuickPageLoading({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "/";
  const wait = appIsOpen ? loadingDelay(path) : null;
  if (wait) use(wait);
  return children;
}
