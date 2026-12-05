import { ViewTransition } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { PageShell } from "@/src/components/layout/page-shell";
import { cn } from "@/lib/utils";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { productBrand } from "@/src/config/brand";
import { EdgeConnectLockup } from "@/src/components/brand/edgeconnect-lockup";

type PageLoadingProps = {
  /** `md` for detail/forms, `lg` for directories/workspaces. */
  size?: "md" | "lg" | "xl";
  /** Show a secondary nav strip skeleton (People / Administration / Payroll). */
  showNav?: boolean;
  /** Approximate rows for a list/directory skeleton. */
  rows?: number;
  /** Metric tile count in the hub summary strip. */
  metrics?: number;
  /**
   * Show the EdgeConnect lockup above the skeleton (the app-wide loading
   * screen). Static on purpose: the skeleton already shows progress.
   */
  brand?: boolean;
};

/**
 * Shared route-level loading shell — mirrors hub metric tiles + mobile cards /
 * desktop list so navigations do not flash a different layout.
 */
export function PageLoading({
  size = "lg",
  showNav = true,
  rows = 6,
  metrics = 4,
  brand = false,
}: PageLoadingProps) {
  const metricCount = Math.min(Math.max(metrics, 1), 6);

  // Fades out as the real page arrives (View Transitions; see nx-skeleton-exit).
  return (
    <ViewTransition exit="nx-skeleton-exit" default="none">
      <PageShell size={size}>
        {brand ? (
          <div
            role="status"
            aria-label={`Loading ${productBrand.name}`}
            className="flex justify-center py-1 opacity-90"
            data-testid="loading-brand"
          >
            <EdgeConnectLockup size="xs" />
          </div>
        ) : null}
        {showNav ? (
          <div className="-mt-1 flex flex-wrap gap-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-8 w-24" />
          </div>
        ) : null}

        <div className="space-y-3">
          <Skeleton className="h-8 w-48 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>

        <section
          className={cn(
            "grid gap-3",
            metricCount <= 2
              ? "sm:grid-cols-2"
              : metricCount === 3
                ? "sm:grid-cols-2 lg:grid-cols-3"
                : "sm:grid-cols-2 lg:grid-cols-4",
          )}
        >
          {Array.from({ length: metricCount }, (_, index) => (
            <div
              key={index}
              className={cn("rounded-xl p-4", UI_ELEVATION.surface)}
            >
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-3 h-8 w-16" />
              <Skeleton className="mt-3 h-3 w-28 max-w-full" />
            </div>
          ))}
        </section>

        {/* Mobile card rows */}
        <div className="flex flex-col gap-3 lg:hidden">
          {Array.from({ length: rows }, (_, index) => (
            <div
              key={index}
              className={cn("rounded-xl p-4", UI_ELEVATION.surface)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-44 max-w-full" />
                  <Skeleton className="h-3 w-32 max-w-full" />
                  <Skeleton className="h-3 w-24 max-w-full" />
                </div>
                <Skeleton className="mt-0.5 size-4 shrink-0 rounded" />
              </div>
            </div>
          ))}
        </div>

        {/* Desktop list rows */}
        <div className="hidden divide-y divide-border/60 lg:block">
          {Array.from({ length: rows }, (_, index) => (
            <div
              key={index}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-56 max-w-full" />
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
              <Skeleton className="h-8 w-20 shrink-0" />
            </div>
          ))}
        </div>
      </PageShell>
    </ViewTransition>
  );
}
