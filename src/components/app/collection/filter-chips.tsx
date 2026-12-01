import Link from "next/link";
import { X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  buildListFilterUrl,
  removeFilterValue,
  type FilterParams,
} from "@/src/lib/list-filter-url";

export type FilterChip = {
  key: string;
  /** For multi-value filters: remove only this value. */
  value?: string;
  label: string;
};

/**
 * Active filters as removable chips (URL-synced). Removing a chip keeps every
 * other filter, the search and the sort, and returns to page 1.
 */
export function FilterChips({
  basePath,
  values,
  chips,
  clearHref,
}: {
  basePath: string;
  values: FilterParams;
  chips: FilterChip[];
  /** Adds a "Clear all" link when two or more chips are active. */
  clearHref?: string;
}) {
  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Active filters</span>
      {chips.map((chip) => (
        <Badge
          key={`${chip.key}-${chip.value ?? "all"}`}
          variant="outline"
          className="gap-1 pr-1"
        >
          {chip.label}
          <Link
            href={buildListFilterUrl(
              basePath,
              removeFilterValue(values, chip.key, chip.value),
            )}
            scroll={false}
            className="inline-flex size-10 items-center justify-center rounded-full hover:bg-muted xl:size-6"
            aria-label={`Remove ${chip.label} filter`}
          >
            <X className="size-3" />
          </Link>
        </Badge>
      ))}
      {clearHref && chips.length > 1 ? (
        <Link
          href={clearHref}
          scroll={false}
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Clear all
        </Link>
      ) : null}
    </div>
  );
}
