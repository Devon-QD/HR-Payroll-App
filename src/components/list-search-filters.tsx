"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type * as React from "react";
import { MoreHorizontal, Search, SlidersHorizontal, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterChips } from "@/src/components/app/collection/filter-chips";
import {
  SavedViews,
  useSavedViewCount,
} from "@/src/components/app/collection/saved-views";
import { OverflowMenu, type OverflowMenuItem } from "@/src/components/overflow-menu";
import { downloadExcelFile } from "@/src/modules/reports/components/report-download-button";
import {
  buildListFilterUrl,
  countActiveFilters,
  normalizeFilterValues,
  type FilterParams,
} from "@/src/lib/list-filter-url";

const SEARCH_DEBOUNCE_MS = 250;

export type ListFilterOption = {
  value: string;
  label: string;
};

export type ListFilterField =
  | {
      type: "checkbox";
      name: string;
      label: string;
      options: ListFilterOption[];
      multi?: boolean;
    }
  | {
      type: "date";
      name: string;
      label: string;
    };

export type ActiveFilterChip = {
  key: string;
  value?: string;
  label: string;
};

type ListSearchFiltersProps = {
  basePath: string;
  searchParam?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  clearHref: string;
  fields: ListFilterField[];
  values: FilterParams;
  chips?: ActiveFilterChip[];
  /** Extra controls at the end of the search row. */
  trailing?: React.ReactNode;
  /** Offer "Saved views" in the ⋯ menu for this list. */
  savedViews?: { listId: string; currentHref: string };
  /**
   * Show a "Filters" button beside the search box instead of hiding the
   * filters in the ⋯ menu, and show Clear only when there is something to
   * clear. "/" then jumps to the search box.
   */
  openControls?: boolean;
  /** Extra ⋯ menu items: an Excel export (fetched, never prefetched) and links. */
  excelHref?: string;
  menuLinks?: Array<{ key: string; label: string; href: string }>;
};

function FilterCheckbox({
  name,
  value,
  label,
  checked,
  multi,
}: {
  name: string;
  value: string;
  label: string;
  checked: boolean;
  multi: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60">
      <input
        type={multi ? "checkbox" : "radio"}
        name={name}
        value={value}
        defaultChecked={checked}
        className="size-4 shrink-0 rounded border border-input accent-primary"
      />
      <span>{label}</span>
    </label>
  );
}

export function ListSearchFilters({
  basePath,
  searchParam = "query",
  searchPlaceholder = "Search…",
  searchValue = "",
  clearHref,
  fields,
  values,
  chips = [],
  trailing,
  savedViews,
  openControls = false,
  excelHref,
  menuLinks = [],
}: ListSearchFiltersProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const valuesRef = useRef(values);

  const [query, setQuery] = useState(searchValue);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const savedViewCount = useSavedViewCount(savedViews?.listId ?? "");

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  // Open-controls lists keep other URL state (a tab) beside the filters, so
  // only the filter fields count there.
  const activeFilterCount = openControls
    ? fields.reduce(
        (count, field) => count + normalizeFilterValues(values[field.name]).filter(Boolean).length,
        0,
      )
    : countActiveFilters(values, searchParam);
  const visibleChips = useMemo(() => chips.filter(Boolean), [chips]);
  const hasActiveSearch = Boolean(searchValue || query.trim());
  const showMode = typeof values.show === "string" ? values.show : undefined;
  // A list's default mode (People's show=all) is not something to clear.
  const hasClearableState = hasActiveSearch || activeFilterCount > 0;

  const menuItems: OverflowMenuItem[] = [
    ...(fields.length > 0 && !openControls
      ? [
          {
            key: "filters",
            label: `${filtersOpen ? "Hide filters" : "Filters"}${activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}`,
            onSelect: () => setFiltersOpen((open) => !open),
          },
        ]
      : []),
    ...(savedViews
      ? [
          {
            key: "views",
            label: `Saved views${savedViewCount > 0 ? ` (${savedViewCount})` : ""}`,
            onSelect: () => setViewsOpen(true),
          },
        ]
      : []),
    ...(excelHref
      ? [
          {
            key: "excel",
            label: "Download Excel",
            onSelect: () => {
              void downloadExcelFile(excelHref);
            },
          },
        ]
      : []),
    ...menuLinks,
  ];

  // Phones: search, filters and the menu share one line when nothing else is on it.
  const oneLine = openControls && !trailing;

  function navigateToSearch(nextQuery: string) {
    const href = buildListFilterUrl(basePath, {
      ...valuesRef.current,
      [searchParam]: nextQuery || undefined,
    });

    startTransition(() => {
      router.replace(href, { scroll: false });
      router.refresh();
    });
  }

  // "/" jumps to the search box, unless someone is already typing.
  useEffect(() => {
    if (!openControls) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openControls]);

  // Keep the input in sync with URL-driven props (Clear, back/forward),
  // but do not clobber text while the user is actively typing.
  useEffect(() => {
    if (inputRef.current && document.activeElement === inputRef.current) {
      return;
    }

    setQuery(searchValue);
  }, [searchValue]);

  // Live-update the search query as the user types (no Enter required).
  useEffect(() => {
    if (query.trim() === searchValue.trim()) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      navigateToSearch(query.trim());
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
    // navigateToSearch closes over latest valuesRef / router; omit from deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [query, searchValue, basePath, searchParam, router]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    // A form inside a `trailing` dialog (portalled, so not inside this form in
    // the page) still bubbles its submit here through React: leave it alone.
    if (event.target !== event.currentTarget) return;
    // Filters still use native GET. Search typing is live; Enter should not
    // fight the debounced replace with a second full navigation.
    if (fields.length === 0 || !filtersOpen) {
      event.preventDefault();
      navigateToSearch(query.trim());
    }
  }

  return (
    <section aria-label="Search and filters" className="pb-1">
      <form
        method="get"
        action={basePath}
        onSubmit={onSubmit}
      >
        {showMode ? <input type="hidden" name="show" value={showMode} /> : null}
        {typeof values.sort === "string" && values.sort ? (
          <input type="hidden" name="sort" value={values.sort} />
        ) : null}
        {typeof values.order === "string" && values.order ? (
          <input type="hidden" name="order" value={values.order} />
        ) : null}
        {/* Open-controls lists keep their other URL state (a tab, say) when
            the filters are applied. */}
        {openControls
          ? Object.entries(values)
              .filter(
                ([key, value]) =>
                  typeof value === "string" &&
                  value &&
                  ![searchParam, "page", "show", "sort", "order"].includes(key) &&
                  !fields.some((field) => field.name === key),
              )
              .map(([key, value]) => (
                <input key={key} type="hidden" name={key} value={value as string} />
              ))
          : null}

        <div className={cn("flex items-center", oneLine ? "gap-2 sm:flex-wrap sm:gap-3" : "flex-wrap gap-3")}>
          <div className={cn("relative flex-1", oneLine ? "min-w-0 sm:min-w-[min(100%,20rem)] sm:basis-[20rem]" : "min-w-[min(100%,20rem)] basis-[20rem]")}>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              id={searchParam}
              name={searchParam}
              type="search"
              value={query}
              onValueChange={setQuery}
              placeholder={searchPlaceholder}
              className={openControls ? "pl-8 sm:pr-8" : "pl-8"}
              aria-label="Search"
              autoComplete="off"
            />
            {openControls ? (
              <kbd
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-border px-1.5 text-[0.625rem] leading-4 text-muted-foreground sm:inline"
              >
                /
              </kbd>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {openControls && fields.length > 0 ? (
              <Button
                type="button"
                variant={filtersOpen || activeFilterCount > 0 ? "secondary" : "outline"}
                aria-expanded={filtersOpen}
                aria-controls="list-search-filters-panel"
                data-testid="list-filters-button"
                onClick={() => setFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal />
                <span className={oneLine ? "sr-only sm:not-sr-only" : undefined}>Filters</span>
                {activeFilterCount > 0 ? (
                  <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs leading-5 font-semibold text-primary-foreground">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Button>
            ) : null}
            {/* Search runs as you type; Clear wakes up once there is
                something to clear. */}
            {hasClearableState ? (
              <Button
                nativeButton={false}
                variant="outline"
                data-testid="list-clear"
                render={<Link href={clearHref} />}
                onClick={() => setQuery("")}
              >
                <X />
                <span className={oneLine ? "sr-only sm:not-sr-only" : undefined}>Clear</span>
              </Button>
            ) : openControls ? null : (
              <Button type="button" variant="outline" disabled>
                <X />
                Clear
              </Button>
            )}
            {trailing}
            {menuItems.length > 0 ? (
              <OverflowMenu
                label={
                  activeFilterCount > 0
                    ? `List options (${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} on)`
                    : "List options"
                }
                testId="list-options"
                trigger={
                  <span className="relative inline-flex">
                    <MoreHorizontal className="size-4" aria-hidden />
                    {activeFilterCount > 0 && !openControls ? (
                      <span
                        aria-hidden
                        className="absolute -top-1.5 -right-2 inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] leading-4 font-semibold text-primary-foreground"
                      >
                        {activeFilterCount}
                      </span>
                    ) : null}
                  </span>
                }
                items={menuItems}
              />
            ) : null}
          </div>
        </div>

        {fields.length > 0 && (
          <div
            id="list-search-filters-panel"
            hidden={!filtersOpen}
            className="mt-4 rounded-lg border border-border bg-muted/20 p-4"
          >
            <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
              {fields.map((field) => {
                if (field.type === "date") {
                  const currentValue = values[field.name];
                  const dateValue =
                    typeof currentValue === "string" ? currentValue : "";

                  return (
                    <div key={field.name}>
                      <p className="mb-2 text-xs font-semibold tracking-wide uppercase text-muted-foreground">
                        {field.label}
                      </p>
                      <Input
                        type="date"
                        name={field.name}
                        defaultValue={dateValue}
                        className="bg-background"
                      />
                    </div>
                  );
                }

                const selected = normalizeFilterValues(values[field.name]);
                const multi = field.multi ?? true;

                return (
                  <fieldset key={field.name} className="min-w-0">
                    <legend className="mb-2 text-xs font-semibold tracking-wide uppercase text-muted-foreground">
                      {field.label}
                    </legend>
                    <div className="space-y-0.5">
                      {field.options.map((option) => (
                        <FilterCheckbox
                          key={option.value}
                          name={field.name}
                          value={option.value}
                          label={option.label}
                          checked={selected.includes(option.value)}
                          multi={multi}
                        />
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setFiltersOpen(false)}
              >
                Close
              </Button>
              <Button type="submit">Apply filters</Button>
            </div>
          </div>
        )}
      </form>

      {savedViews ? (
        <SavedViews
          listId={savedViews.listId}
          basePath={basePath}
          currentHref={savedViews.currentHref}
          open={viewsOpen}
          onOpenChange={setViewsOpen}
        />
      ) : null}

      {visibleChips.length > 0 && (
        <div className="mt-3">
          <FilterChips basePath={basePath} values={values} chips={visibleChips} />
        </div>
      )}
    </section>
  );
}
