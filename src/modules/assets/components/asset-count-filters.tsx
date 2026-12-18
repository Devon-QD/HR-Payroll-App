import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";

/** The app's icon-chip tones (nx-icon-badge), as on Home's metric cards. */
export type AssetCountTone = "default" | "info" | "success" | "warning" | "danger";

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
  /** Strip only: the small icon before the count. */
  icon?: LucideIcon;
  /** Strip only: the icon chip's tone; a zero count shows it grey. */
  tone?: AssetCountTone;
};

/**
 * The register's counts as one row of filters: each opens the list filtered
 * to it. Replaces the large metric tiles, which mostly showed zeros.
 *
 * `strip` joins them into one thin bar: a tinted icon chip in the app's
 * tone for each count (grey at zero), then the count and label. A count
 * that needs attention and is above zero draws its number in the warning ink.
 */
export function AssetCountFilters({
  items,
  ariaLabel = "Filter by status",
  variant = "pills",
}: {
  items: AssetCountFilter[];
  ariaLabel?: string;
  variant?: "pills" | "strip";
}) {
  if (variant === "strip") {
    return (
      <nav
        aria-label={ariaLabel}
        className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0"
        data-testid="asset-count-filters"
      >
        <div className="inline-flex min-w-max items-stretch divide-x overflow-hidden rounded-lg border bg-card">
          {items.map((item) => {
            const warn = item.attention && item.count > 0;
            const Icon = item.icon;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                aria-label={`${item.label} ${item.count}`}
                title={item.hint}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 whitespace-nowrap py-1.5 pr-3.5 pl-2 text-sm transition-colors xl:min-h-10",
                  item.active
                    ? "bg-primary/10 text-primary shadow-[inset_0_-2px_0_var(--color-primary)]"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {Icon ? (
                  <span
                    className="nx-icon-badge size-7"
                    data-tone={item.count > 0 ? (item.tone ?? "default") : "neutral"}
                    aria-hidden
                  >
                    <Icon className="size-3.5" />
                  </span>
                ) : null}
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    item.active ? undefined : warn ? "text-warning-ink" : item.count > 0 ? "text-foreground" : undefined,
                  )}
                >
                  {item.count}
                </span>
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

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
