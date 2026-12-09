import type { RegisterFilters, RegisterView } from "@/src/modules/registry/data/get-registry";

type Raw = Record<string, string | string[] | undefined>;

function list(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value.filter(Boolean);
  return value ? value.split(",").filter(Boolean) : [];
}

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

const VIEWS: RegisterView[] = ["all", "mine", "department", "reserved", "cancelled", "archived", "bin"];

/** URL → register filters (shared by the page and the export route). */
export function parseRegisterParams(raw: Raw): RegisterFilters {
  const view = one(raw.view) as RegisterView;
  const sort = one(raw.sort);
  const year = Number.parseInt(one(raw.year), 10);
  return {
    query: one(raw.query).slice(0, 120),
    view: VIEWS.includes(view) ? view : "all",
    typeIds: list(raw.type),
    departmentIds: list(raw.department),
    destinationIds: list(raw.destination),
    categoryIds: list(raw.category),
    authorityIds: list(raw.authority),
    sources: list(raw.source).filter((value) => ["GENERATED", "MANUAL", "EXTERNAL", "HISTORICAL"].includes(value)),
    approvalStatuses: list(raw.approval).slice(0, 11),
    tag: one(raw.tag).trim().slice(0, 40) || null,
    from: one(raw.from) || null,
    to: one(raw.to) || null,
    year: Number.isInteger(year) && year > 1900 && year < 2200 ? year : null,
    sort: sort === "reference" || sort === "subject" || sort === "type" ? sort : "date",
    order: one(raw.order) === "asc" ? "asc" : "desc",
    page: Math.max(1, Number.parseInt(one(raw.page), 10) || 1),
  };
}
