/** Filters of the "All requests" list on the Leave page, read from the address. */

export const LEAVE_STATUS_FILTERS = {
  waiting: { label: "Waiting", statuses: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] },
  approved: { label: "Approved or recorded", statuses: ["APPROVED", "RECEIVED"] },
  returned: { label: "Sent back", statuses: ["RETURNED"] },
  rejected: { label: "Rejected", statuses: ["REJECTED"] },
  withdrawn: { label: "Withdrawn or cancelled", statuses: ["WITHDRAWN", "CANCELLED"] },
} as const;

export type LeaveStatusFilter = keyof typeof LEAVE_STATUS_FILTERS;

export const LEAVE_LIST_SORTS = ["employee", "type", "status", "start", "days"] as const;
export type LeaveListSort = (typeof LEAVE_LIST_SORTS)[number];

export type LeaveListFilters = {
  /** Words that must all be found in the name, employee number or request number. */
  q: string;
  /** Leave with at least one day in this year. */
  year: number | null;
  typeId: string | null;
  status: LeaveStatusFilter | null;
  sort: LeaveListSort | null;
  order: "asc" | "desc";
  page: number;
};

type Raw = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/** Anything not understood is ignored, so an old link still opens the list. */
export function parseLeaveListFilters(raw: Raw): LeaveListFilters {
  const year = /^(19|20)\d{2}$/.test(one(raw.year)) ? Number(one(raw.year)) : null;
  const status = one(raw.status);
  const sort = one(raw.sort);
  const page = Number(one(raw.page));
  return {
    q: one(raw.q).slice(0, 100),
    year,
    typeId: one(raw.type) || null,
    status: Object.hasOwn(LEAVE_STATUS_FILTERS, status) ? (status as LeaveStatusFilter) : null,
    sort: (LEAVE_LIST_SORTS as readonly string[]).includes(sort) ? (sort as LeaveListSort) : null,
    order: one(raw.order) === "desc" ? "desc" : "asc",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function hasLeaveListFilters(filters: LeaveListFilters): boolean {
  return Boolean(filters.q || filters.year || filters.typeId || filters.status);
}

/** The first and last year with leave, newest first, for the Year choice. */
export function yearsBetween(first: string | null, last: string | null): number[] {
  if (!first || !last) return [];
  const [from, to] = [Number(first.slice(0, 4)), Number(last.slice(0, 4))];
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => to - i);
}
