import {
  buildListFilterUrl,
  type FilterParams,
} from "@/src/lib/list-filter-url";
import { safeRedirectPath } from "@/src/lib/safe-redirect";

/**
 * URL state for collection screens (DISCOVERY-REPORT §13.4): filters, sort,
 * page and view all live in the query string so a list can be bookmarked,
 * shared, and restored exactly when the user comes back from a record.
 *
 * Everything here is pure so server components, client components and tests
 * build identical links.
 */

export type SortOrder = "asc" | "desc";

export type ListUrlState = {
  /** List route, e.g. `/people`. */
  basePath: string;
  /** Current list params (filters, search, sort, page…). */
  params: FilterParams;
  /** Param names; default `sort` / `order` / `page`. */
  sortParam?: string;
  orderParam?: string;
  pageParam?: string;
};

export type SortState = {
  field: string | undefined;
  order: SortOrder;
};

/** The query param that carries the list URL into a record page. */
export const FROM_PARAM = "from";

function pageParamOf(state: ListUrlState): string {
  return state.pageParam ?? "page";
}

/**
 * Builds `basePath?…` from the list params plus overrides. `undefined` in
 * `overrides` removes a param. The page param is dropped unless `page` is
 * given (any change of filter or sort starts again at page 1).
 */
export function listHref(
  state: ListUrlState,
  overrides: FilterParams = {},
  options: { page?: number } = {},
): string {
  const pageParam = pageParamOf(state);
  const merged: FilterParams = { ...state.params, ...overrides };
  delete merged[pageParam];

  if (pageParam === "page") {
    return buildListFilterUrl(state.basePath, merged, { page: options.page });
  }

  const href = buildListFilterUrl(state.basePath, merged);
  if (options.page === undefined || options.page <= 1) {
    return href;
  }
  const separator = href.includes("?") ? "&" : "?";
  return `${href}${separator}${encodeURIComponent(pageParam)}=${options.page}`;
}

/** The current list URL (including the page), for `?from=` and storage keys. */
export function currentListHref(state: ListUrlState): string {
  const page = parsePageParam(state.params[pageParamOf(state)]);
  return listHref(state, {}, { page: page > 1 ? page : undefined });
}

/**
 * Header click: an inactive column sorts in its default direction; the active
 * column flips direction.
 */
export function nextSortState(
  current: SortState,
  field: string,
  defaultOrder: SortOrder = "asc",
): { field: string; order: SortOrder } {
  if (current.field === field) {
    return { field, order: current.order === "asc" ? "desc" : "asc" };
  }
  return { field, order: defaultOrder };
}

/** Link for a sortable column header; resets to page 1. */
export function sortHref(
  state: ListUrlState,
  current: SortState,
  field: string,
  defaultOrder: SortOrder = "asc",
): string {
  const next = nextSortState(current, field, defaultOrder);
  return listHref(state, {
    [state.sortParam ?? "sort"]: next.field,
    [state.orderParam ?? "order"]: next.order,
  });
}

export function ariaSortFor(
  current: SortState,
  field: string,
): "ascending" | "descending" | "none" {
  if (current.field !== field) return "none";
  return current.order === "asc" ? "ascending" : "descending";
}

/** Read `asc` / `desc` from a raw param, falling back to `fallback`. */
export function parseSortOrder(
  raw: string | string[] | undefined,
  fallback: SortOrder = "asc",
): SortOrder {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "asc" || value === "desc" ? value : fallback;
}

/** Positive integer page from a raw param; anything else is page 1. */
export function parsePageParam(raw: string | string[] | number | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed =
    typeof value === "number" ? value : Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

export function clampPage(page: number, totalPages: number): number {
  const max = Math.max(1, Math.floor(totalPages));
  return Math.min(Math.max(1, Math.floor(page)), max);
}

export function pageHref(state: ListUrlState, page: number): string {
  return listHref(state, {}, { page: page > 1 ? page : undefined });
}

/** Total pages for `total` rows at `pageSize` (never less than 1). */
export function totalPagesFor(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

/** `{ from, to }` (1-based, inclusive) of the rows shown on `page`. */
export function pageRange(
  page: number,
  pageSize: number,
  total: number,
): { from: number; to: number } {
  if (total <= 0) return { from: 0, to: 0 };
  const from = (page - 1) * pageSize + 1;
  return { from: Math.min(from, total), to: Math.min(page * pageSize, total) };
}

export type PageWindowItem = number | "gap";

/**
 * Page numbers to show: first, last, and `siblings` either side of the
 * current page, with `gap` markers where pages are skipped.
 * `pageWindow(6, 12)` → `[1, "gap", 5, 6, 7, "gap", 12]`.
 */
export function pageWindow(
  page: number,
  totalPages: number,
  siblings = 1,
): PageWindowItem[] {
  const last = Math.max(1, totalPages);
  const current = clampPage(page, last);
  const pages = new Set<number>([1, last]);
  for (let p = current - siblings; p <= current + siblings; p += 1) {
    if (p >= 1 && p <= last) pages.add(p);
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const items: PageWindowItem[] = [];
  for (const [index, p] of sorted.entries()) {
    const previous = sorted[index - 1];
    if (previous !== undefined && p - previous === 2) {
      items.push(previous + 1);
    } else if (previous !== undefined && p - previous > 2) {
      items.push("gap");
    }
    items.push(p);
  }
  return items;
}

/**
 * Validated list URL from a raw `from` param: same-origin path only
 * (`safe-redirect.ts`), never another `from`-carrying record link.
 */
export function readFromParam(
  raw: string | string[] | null | undefined,
): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const safe = safeRedirectPath(value, "");
  return safe ? safe : null;
}

/**
 * Record link that remembers the list it was opened from. Existing query
 * params and hash on `href` are kept; an old `from` is replaced.
 */
export function withFromParam(href: string, listHref: string | null | undefined): string {
  const from = readFromParam(listHref ?? undefined);
  if (!from) return href;

  const hashIndex = href.indexOf("#");
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const queryIndex = withoutHash.indexOf("?");
  const path = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const params = new URLSearchParams(
    queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "",
  );
  params.set(FROM_PARAM, from);
  return `${path}?${params.toString()}${hash}`;
}

/** Path part of a URL (`/people?x=1` → `/people`). */
export function pathOf(href: string): string {
  const end = href.search(/[?#]/);
  return end >= 0 ? href.slice(0, end) : href;
}

/**
 * Neighbours of `currentPath` in an ordered list of record paths. A record
 * sub-page (`/people/employees/1/leave`) counts as its record
 * (`/people/employees/1`).
 */
export function neighbourRecords(
  recordPaths: readonly string[],
  currentPath: string,
): { index: number; previous: string | null; next: string | null } {
  const index = recordPaths.findIndex(
    (path) => currentPath === path || currentPath.startsWith(`${path}/`),
  );
  if (index < 0) return { index: -1, previous: null, next: null };
  return {
    index,
    previous: recordPaths[index - 1] ?? null,
    next: recordPaths[index + 1] ?? null,
  };
}

/** Sort rows in memory for lists that already load every row. */
export function sortRows<T>(
  rows: readonly T[],
  accessor: ((row: T) => string | number | Date | null | undefined) | undefined,
  order: SortOrder,
): T[] {
  if (!accessor) return [...rows];
  const direction = order === "asc" ? 1 : -1;
  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  return rows
    .map((row, index) => ({ row, index, key: accessor(row) }))
    .sort((a, b) => {
      const left = a.key;
      const right = b.key;
      // Empty values always last, whatever the direction.
      const leftEmpty = left === null || left === undefined || left === "";
      const rightEmpty = right === null || right === undefined || right === "";
      if (leftEmpty || rightEmpty) {
        if (leftEmpty && rightEmpty) return a.index - b.index;
        return leftEmpty ? 1 : -1;
      }
      let result: number;
      if (left instanceof Date || right instanceof Date) {
        result = new Date(left).getTime() - new Date(right).getTime();
      } else if (typeof left === "number" && typeof right === "number") {
        result = left - right;
      } else {
        result = collator.compare(String(left), String(right));
      }
      return result === 0 ? a.index - b.index : result * direction;
    })
    .map((entry) => entry.row);
}

/** Slice an in-memory list to one page. */
export function paginateRows<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): { rows: T[]; page: number; totalPages: number; total: number } {
  const total = rows.length;
  const totalPages = totalPagesFor(total, pageSize);
  const current = clampPage(page, totalPages);
  const start = (current - 1) * pageSize;
  return {
    rows: rows.slice(start, start + pageSize),
    page: current,
    totalPages,
    total,
  };
}

/**
 * Point the breadcrumb for the list a record was opened from back at that
 * exact list URL (filters, sort, page), so "back" restores the user's place.
 */
export function applyListReturnToCrumbs<
  T extends { href: string; current?: boolean },
>(crumbs: T[], from: string | null | undefined): T[] {
  const safe = readFromParam(from ?? undefined);
  if (!safe) return crumbs;
  const listPath = pathOf(safe);
  return crumbs.map((crumb) =>
    !crumb.current && crumb.href === listPath ? { ...crumb, href: safe } : crumb,
  );
}
