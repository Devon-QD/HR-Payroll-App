"use client";

import { useEffect } from "react";

import { ErrorState, NotFoundState } from "@/src/components/app/states/states";
import { PageShell } from "@/src/components/layout/page-shell";

type RouteErrorStateProps = {
  error: Error & { digest?: string };
  unstable_retry: () => void;
  /** Area home, e.g. `/payroll`. */
  homeHref?: string;
  homeLabel?: string;
};

/**
 * Shared fallback for `error.tsx` boundaries. Server errors arrive with a
 * generic message in production; `digest` matches the server log entry.
 */
export function RouteErrorState({
  error,
  unstable_retry,
  homeHref = "/",
  homeLabel = "Dashboard",
}: RouteErrorStateProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <PageShell size="md" className="justify-center">
      <ErrorState
        digest={error.digest}
        onRetry={() => unstable_retry()}
        homeHref={homeHref}
        homeLabel={homeLabel}
      />
    </PageShell>
  );
}

export function RouteNotFoundState({
  homeHref = "/",
  homeLabel = "Dashboard",
}: {
  homeHref?: string;
  homeLabel?: string;
}) {
  return (
    <PageShell size="md" className="justify-center">
      <NotFoundState homeHref={homeHref} homeLabel={homeLabel} />
    </PageShell>
  );
}
