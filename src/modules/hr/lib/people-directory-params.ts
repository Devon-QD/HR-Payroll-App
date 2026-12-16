import type { EmployeeDirectoryFilters } from "@/src/modules/hr/data/get-employees";

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  const one = Array.isArray(value) ? value[0] : value;
  return one?.trim() ? one : undefined;
}

/**
 * The People directory's URL → filters. Shared by the page and its Excel
 * download, so the file always lists what the page shows.
 */
export function parsePeopleDirectorySearchParams(
  params: RawParams,
  { canIncludeBoard }: { canIncludeBoard: boolean },
): EmployeeDirectoryFilters {
  const page = Number(first(params.page));
  return {
    query: first(params.query),
    status: first(params.status),
    employmentType: first(params.employmentType),
    workforceCategory: first(params.workforceCategory),
    departmentId: first(params.departmentId),
    page: Number.isInteger(page) && page > 0 ? page : 1,
    // The directory always lists everyone (paged, filtered).
    show: "all",
    sort: first(params.sort),
    order: first(params.order),
    // Board members are payroll-only and hidden by default; HR can bring
    // them back with the "Include Board members" chip.
    includeBoard: canIncludeBoard && first(params.includeBoard) === "1",
    view: first(params.view) as EmployeeDirectoryFilters["view"],
  };
}
