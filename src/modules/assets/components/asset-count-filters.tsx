import Link from "next/link";

import { cn } from "@/lib/utils";

export type AssetCountFilter = {
  key: string;
  label: string;
  count: number;
  href: string;
  active: boolean;
  /** Change since this month's snapshot, shown on hover. */
  hint?: string;
  /** Draws the count in the warning colour when it is above zero. */
  attention?: boolean;
};

/**
 * The register's counts as one row of filters: each opens the list filtered
 * to it. Replaces the large metric tiles, which mostly showed zeros.
 */
export function AssetCountFilters({
  items,
  ariaLabel = "Filter by status",
}: {
  items: AssetCountFilter[];
  ariaLabel?: string;
}) {
  return (
    <nav aria-label={ariaLabel} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" data-testid="asset-count-filters">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          title={item.hint}
          className={cn(
            "inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors xl:min-h-9",
            item.active
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          {item.label}
          <span
            className={cn(
              "font-semibold tabular-nums",
              !item.active && item.attention && item.count > 0 ? "text-warning-ink" : undefined,
            )}
          >
            {item.count}
          </span>
        </Link>
      ))}
    </nav>
  );
}
