import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  clampPage,
  pageHref,
  pageRange,
  pageWindow,
  type ListUrlState,
} from "@/src/lib/collection-url";

const PAGE_LINK =
  "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-none border border-border px-2 text-sm transition-colors duration-hover hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * URL-synced pagination: every control is a link to the same list URL with
 * a different `page`, so back/forward, bookmarks and `?from=` all keep the
 * page. Renders nothing for a single page unless `alwaysShowSummary`.
 */
export function Pagination({
  url,
  page,
  totalPages,
  total,
  pageSize,
  itemLabel = "record",
  itemLabelPlural,
  alwaysShowSummary = true,
  className,
}: {
  url: ListUrlState;
  page: number;
  totalPages: number;
  /** Total matching rows (for "Showing 1–25 of 120"). */
  total?: number;
  pageSize?: number;
  /** Singular noun for the summary ("person", "request"…). */
  itemLabel?: string;
  /** Plural noun (default `itemLabel` + "s"). */
  itemLabelPlural?: string;
  alwaysShowSummary?: boolean;
  className?: string;
}) {
  const last = Math.max(1, totalPages);
  const current = clampPage(page, last);

  if (last <= 1 && !alwaysShowSummary) return null;

  const plural = itemLabelPlural ?? `${itemLabel}s`;
  const summary =
    total !== undefined && pageSize
      ? (() => {
          const { from, to } = pageRange(current, pageSize, total);
          const noun = total === 1 ? itemLabel : plural;
          return total === 0
            ? `No ${plural}`
            : `Showing ${from}–${to} of ${total} ${noun}`;
        })()
      : total !== undefined
        ? `${total} ${total === 1 ? itemLabel : plural}`
        : `Page ${current} of ${last}`;

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4",
        className,
      )}
    >
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {summary}
      </p>

      {last > 1 ? (
        <div className="flex items-center gap-1">
          {current > 1 ? (
            <Link
              href={pageHref(url, current - 1)}
              className={PAGE_LINK}
              rel="prev"
            >
              <ChevronLeft className="size-4" aria-hidden />
              <span className="hidden sm:inline">Previous</span>
              <span className="sr-only sm:hidden">Previous page</span>
            </Link>
          ) : (
            <span className={cn(PAGE_LINK, "pointer-events-none opacity-50")} aria-disabled>
              <ChevronLeft className="size-4" aria-hidden />
              <span className="hidden sm:inline">Previous</span>
            </span>
          )}

          <ul className="hidden items-center gap-1 sm:flex" role="list">
            {pageWindow(current, last).map((item, index) =>
              item === "gap" ? (
                <li
                  key={`gap-${index}`}
                  className="px-1 text-sm text-muted-foreground"
                  aria-hidden
                >
                  …
                </li>
              ) : (
                <li key={item}>
                  {item === current ? (
                    <span
                      className={cn(
                        PAGE_LINK,
                        "border-primary bg-primary text-primary-foreground hover:bg-primary",
                      )}
                      aria-current="page"
                    >
                      {item}
                    </span>
                  ) : (
                    <Link
                      href={pageHref(url, item)}
                      className={PAGE_LINK}
                      aria-label={`Page ${item}`}
                    >
                      {item}
                    </Link>
                  )}
                </li>
              ),
            )}
          </ul>
          <span className="px-2 text-xs tabular-nums text-muted-foreground sm:hidden">
            {current} / {last}
          </span>

          {current < last ? (
            <Link
              href={pageHref(url, current + 1)}
              className={PAGE_LINK}
              rel="next"
            >
              <span className="hidden sm:inline">Next</span>
              <span className="sr-only sm:hidden">Next page</span>
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          ) : (
            <span className={cn(PAGE_LINK, "pointer-events-none opacity-50")} aria-disabled>
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="size-4" aria-hidden />
            </span>
          )}
        </div>
      ) : null}
    </nav>
  );
}
