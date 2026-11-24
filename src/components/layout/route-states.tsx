"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CircleAlert, FileQuestion, Home, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { EmptyState } from "@/src/components/layout/page-section";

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
      <EmptyState
        title="Something went wrong"
        description="This page could not be loaded. Try again — if it keeps happening, send the reference below to your administrator."
        action={
          <>
            <Button type="button" onClick={() => unstable_retry()}>
              <RotateCw />
              Try again
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href={homeHref} />}
            >
              <Home />
              {homeLabel}
            </Button>
          </>
        }
      >
        <CircleAlert
          className="mx-auto size-8 text-destructive"
          aria-hidden
        />
        {error.digest ? (
          <p className="font-mono text-xs text-muted-foreground">
            Reference: {error.digest}
          </p>
        ) : null}
      </EmptyState>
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
      <EmptyState
        title="Page not found"
        description="This record or page doesn't exist, or you don't have access to it."
        action={
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={homeHref} />}
          >
            <Home />
            {homeLabel}
          </Button>
        }
      >
        <FileQuestion
          className="mx-auto size-8 text-muted-foreground"
          aria-hidden
        />
      </EmptyState>
    </PageShell>
  );
}
