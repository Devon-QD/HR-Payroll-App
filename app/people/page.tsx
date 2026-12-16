import type { Metadata } from "next";

import { EmployeeDirectory } from "@/src/modules/hr/components/employee-directory";
import {
  getEmployees,
  type EmployeeDirectoryFilters,
} from "@/src/modules/hr/data/get-employees";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { parsePeopleDirectorySearchParams } from "@/src/modules/hr/lib/people-directory-params";
import { todayIsoDate } from "@/src/lib/today";

export const metadata: Metadata = {
  title: "People",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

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
  const filters: EmployeeDirectoryFilters = parsePeopleDirectorySearchParams(
    params,
    { canIncludeBoard },
  );

  const data = await getEmployees(filters);

  return (
    <EmployeeDirectory
      data={data}
      filters={filters}
      canIncludeBoard={canIncludeBoard}
      today={todayIsoDate()}
    />
  );
}
