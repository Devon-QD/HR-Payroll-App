import type { Metadata } from "next";
import { cookies } from "next/headers";

import { todayIsoDate } from "@/src/lib/today";
import { EmployeeDirectory } from "@/src/modules/hr/components/employee-directory";
import { getPeopleDirectoryPage } from "@/src/modules/hr/data/get-people-directory-page";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { PEOPLE_LAYOUT_COOKIE } from "@/src/modules/hr/lib/people-layout";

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
  const [capabilities, params, cookieStore] = await Promise.all([
    requirePeopleDirectoryAccess(),
    searchParams,
    cookies(),
  ]);
  const page = await getPeopleDirectoryPage(capabilities, params, {
    savedLayout: cookieStore.get(PEOPLE_LAYOUT_COOKIE)?.value,
  });

  return <EmployeeDirectory page={page} today={todayIsoDate()} />;
}
