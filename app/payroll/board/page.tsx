import type { Metadata } from "next";

import { BoardMembersDirectory } from "@/src/modules/payroll/components/board-members-directory";
import { getBoardMembers } from "@/src/modules/payroll/data/get-board-members";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Payroll · Board members",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  sort?: string;
  order?: string;
}>;

export default async function PayrollBoardMembersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [, params] = await Promise.all([
    requirePayrollViewAccess(),
    searchParams,
  ]);
  const data = await getBoardMembers();

  return (
    <BoardMembersDirectory
      data={data}
      sort={{ field: params.sort, order: params.order }}
    />
  );
}
