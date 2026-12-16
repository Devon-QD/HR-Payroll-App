import type { Metadata } from "next";

import { todayIsoDate } from "@/src/lib/today";
import { EmployeeDirectory } from "@/src/modules/hr/components/employee-directory";
import { getPeopleDirectoryPage } from "@/src/modules/hr/data/get-people-directory-page";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";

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
  const page = await getPeopleDirectoryPage(capabilities, params);

  return <EmployeeDirectory page={page} today={todayIsoDate()} />;
}
