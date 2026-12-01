import type { Metadata } from "next";

import {
  AccessDirectory,
  type AccessDirectoryTab,
  type AccessUserFilter,
} from "@/src/modules/admin/components/access-directory";
import { getAccessAdministration } from "@/src/modules/admin/data/get-access-administration";

export const metadata: Metadata = {
  title: "Users and Roles",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  tab?: string;
  filter?: string;
  sort?: string;
  order?: string;
}>;

function parseTab(value: string | undefined): AccessDirectoryTab {
  return value === "roles" ? "roles" : "users";
}

function parseUserFilter(value: string | undefined): AccessUserFilter | null {
  if (value === "no-roles" || value === "inactive") {
    return value;
  }
  return null;
}

export default async function AccessPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const tab = parseTab(params.tab);
  const userFilter = tab === "users" ? parseUserFilter(params.filter) : null;
  const data = await getAccessAdministration();

  return (
    <AccessDirectory
      users={data.users}
      roles={data.roles}
      tab={tab}
      userFilter={userFilter}
      sort={{ field: params.sort, order: params.order }}
    />
  );
}
