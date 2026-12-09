import type { RegisterFilters, RegisterStatus, RegisterView } from "@/src/modules/registry/data/get-registry";

type Raw = Record<string, string | string[] | undefined>;

function list(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value.filter(Boolean);
  return value ? value.split(",").filter(Boolean) : [];
}

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

const VIEWS: RegisterView[] = ["all", "mine", "department"];
const STATUSES: RegisterStatus[] = ["current", "reserved", "cancelled", "archived", "bin"];

/**
 * URL → register filters (shared by the page and the export route).
 *
 * Before v0.85.0 the status lists were tabs (`view=reserved|cancelled|
 * archived|bin`) and "Sent to" was its own filter (`destination`). Those
 * links and saved views still work: the old views map to `status`, and
 * `destination` joins `authority` (issued by or sent to).
 */
export function parseRegisterParams(raw: Raw): RegisterFilters {
  const rawView = one(raw.view);
  const rawStatus = one(raw.status) as RegisterStatus;
  const view: RegisterView = VIEWS.includes(rawView as RegisterView) ? (rawView as RegisterView) : "all";
  const status: RegisterStatus = STATUSES.includes(rawStatus)
    ? rawStatus
    : STATUSES.includes(rawView as RegisterStatus)
      ? (rawView as RegisterStatus)
      : "current";
  const authorityIds = [...new Set([...list(raw.authority), ...list(raw.destination)])];
  const sort = one(raw.sort);
  const year = Number.parseInt(one(raw.year), 10);
  const validYear = Number.isInteger(year) && year > 1900 && year < 2200;
  return {
    query: one(raw.query).slice(0, 120),
    view,
    status,
    typeIds: list(raw.type),
    departmentIds: list(raw.department),
    categoryIds: list(raw.category),
    authorityIds,
    sources: list(raw.source).filter((value) => ["GENERATED", "MANUAL", "EXTERNAL", "HISTORICAL"].includes(value)),
    approvalStatuses: list(raw.approval).slice(0, 11),
    tag: one(raw.tag).trim().slice(0, 40) || null,
    // "Year" (before v0.85.0) becomes the date range it stands for.
    from: one(raw.from) || (validYear ? `${year}-01-01` : null),
    to: one(raw.to) || (validYear ? `${year}-12-31` : null),
    year: null,
    sort: sort === "reference" || sort === "subject" || sort === "type" ? sort : "date",
    order: one(raw.order) === "asc" ? "asc" : "desc",
    page: Math.max(1, Number.parseInt(one(raw.page), 10) || 1),
  };
}
