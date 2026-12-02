import type { Metadata } from "next";

import { EmployeeDirectory } from "@/src/modules/hr/components/employee-directory";
import {
  getEmployees,
  type EmployeeDirectoryFilters,
} from "@/src/modules/hr/data/get-employees";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "People",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  query?: string;
  status?: string;
  employmentType?: string;
  workforceCategory?: string;
  departmentId?: string;
  page?: string;
  show?: string;
  sort?: string;
  order?: string;
  includeBoard?: string;
}>;

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [capabilities, params] = await Promise.all([
    requirePeopleDirectoryAccess(),
    searchParams,
  ]);

  const canIncludeBoard = capabilities.can("people.manage");
  const filters: EmployeeDirectoryFilters = {
    query: params.query,
    status: params.status,
    employmentType: params.employmentType,
    workforceCategory: params.workforceCategory,
    departmentId: params.departmentId,
    page: params.page ? Number(params.page) : 1,
    // List everyone by default (with paging + filters); the typeahead-only
    // view hid the directory until you typed 3 letters.
    show: params.show === "search" ? undefined : "all",
    sort: params.sort,
    order: params.order,
    // Board members are payroll-only and hidden by default; HR can bring
    // them back with the "Include Board members" chip.
    includeBoard: canIncludeBoard && params.includeBoard === "1",
  };

  const data = await getEmployees(filters);

  return (
    <EmployeeDirectory
      data={data}
      filters={filters}
      canIncludeBoard={canIncludeBoard}
    />
  );
}
