import type { ReactNode } from "react";

import {
  ListSearchFilters,
  type ActiveFilterChip,
  type ListFilterField,
} from "@/src/components/list-search-filters";
import {
  deriveFilterChips,
  type FilterParams,
} from "@/src/lib/list-filter-url";

export type { ListFilterField as FilterField } from "@/src/components/list-search-filters";

/**
 * Search + filter panel + active chips for a collection (URL-synced through
 * `list-filter-url.ts`). Chips are derived from `fields` unless given.
 */
export function FilterBar({
  basePath,
  values,
  fields = [],
  searchParam = "query",
  searchPlaceholder,
  chips,
  clearHref,
  trailing,
}: {
  basePath: string;
  values: FilterParams;
  fields?: ListFilterField[];
  searchParam?: string;
  searchPlaceholder?: string;
  chips?: ActiveFilterChip[];
  clearHref?: string;
  trailing?: ReactNode;
}) {
  const searchValue = values[searchParam];
  const derivedChips =
    chips ??
    deriveFilterChips(
      fields.map((field) => ({
        name: field.name,
        label: field.label,
        options: field.type === "checkbox" ? field.options : undefined,
      })),
      values,
    );

  return (
    <ListSearchFilters
      basePath={basePath}
      clearHref={clearHref ?? basePath}
      searchParam={searchParam}
      searchPlaceholder={searchPlaceholder}
      searchValue={typeof searchValue === "string" ? searchValue : ""}
      values={values}
      fields={fields}
      chips={derivedChips}
      trailing={trailing}
    />
  );
}
