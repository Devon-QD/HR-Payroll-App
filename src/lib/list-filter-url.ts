export type FilterParamValue = string | string[] | undefined;

export type FilterParams = Record<string, FilterParamValue>;

function appendParam(
  params: URLSearchParams,
  key: string,
  value: FilterParamValue,
) {
  if (value === undefined || value === "") {
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (item) {
        params.append(key, item);
      }
    }
    return;
  }

  params.set(key, value);
}

export function buildListFilterUrl(
  basePath: string,
  values: FilterParams,
  options?: {
    omitKeys?: string[];
    page?: number;
  },
): string {
  const params = new URLSearchParams();
  const omitted = new Set(options?.omitKeys ?? []);

  for (const [key, value] of Object.entries(values)) {
    if (omitted.has(key) || key === "page") {
      continue;
    }

    appendParam(params, key, value);
  }

  if (options?.page !== undefined && options.page > 0) {
    params.set("page", String(options.page));
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function normalizeFilterValues(
  value: string | string[] | undefined,
): string[] {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value.filter(Boolean) : [value];
}

export function countActiveFilters(
  values: FilterParams,
  searchParam = "query",
): number {
  return Object.entries(values).reduce((count, [key, value]) => {
    if (
      key === searchParam ||
      key === "page" ||
      key === "show" ||
      // Which asset register is open: a place, not a filter.
      key === "register" ||
      key === "sort" ||
      key === "order"
    ) {
      return count;
    }

    if (Array.isArray(value)) {
      return count + value.filter(Boolean).length;
    }

    return value ? count + 1 : count;
  }, 0);
}

/**
 * Params with one value removed. For a multi-value filter only that value
 * goes (`status=A&status=B` minus `B` → `status=A`); single values clear the
 * key. Used by filter chips so removing one chip keeps the others.
 */
export function removeFilterValue(
  values: FilterParams,
  key: string,
  value?: string,
): FilterParams {
  const next: FilterParams = { ...values };
  const current = values[key];

  if (value === undefined || !Array.isArray(current)) {
    delete next[key];
    return next;
  }

  const remaining = current.filter((item) => item && item !== value);
  if (remaining.length === 0) {
    delete next[key];
  } else {
    next[key] = remaining;
  }
  return next;
}

export type FilterChipSource = {
  name: string;
  label: string;
  options?: { value: string; label: string }[];
};

export type DerivedFilterChip = {
  key: string;
  value?: string;
  label: string;
};

/**
 * Active-filter chips derived from filter field definitions, so screens
 * don't hand-write a chip per filter. Search, page, sort, order and `show`
 * never become chips.
 */
export function deriveFilterChips(
  fields: FilterChipSource[],
  values: FilterParams,
): DerivedFilterChip[] {
  const chips: DerivedFilterChip[] = [];
  for (const field of fields) {
    const selected = normalizeFilterValues(values[field.name]);
    const isMulti = Array.isArray(values[field.name]);
    for (const item of selected) {
      const optionLabel =
        field.options?.find((option) => option.value === item)?.label ?? item;
      chips.push({
        key: field.name,
        value: isMulti ? item : undefined,
        label: `${field.label}: ${optionLabel}`,
      });
    }
  }
  return chips;
}
