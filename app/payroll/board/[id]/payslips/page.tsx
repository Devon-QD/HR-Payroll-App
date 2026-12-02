import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  BoardMemberPayslipsTab,
  BoardMemberRecordFrame,
} from "@/src/modules/payroll/components/board-member-record";
import { getBoardMemberRecord } from "@/src/modules/payroll/data/get-board-members";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Board member · Payslips",
};

export const dynamic = "force-dynamic";

export default async function BoardMemberPayslipsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, capabilities] = await Promise.all([
    params,
    requirePayrollViewAccess(),
  ]);
  const record = await getBoardMemberRecord(id);
  if (!record) {
    notFound();
  }

  return (
    <BoardMemberRecordFrame
      record={record}
      current="payslips"
      canSetup={capabilities.canAny("payroll.setup", "payroll.manage")}
    >
      <BoardMemberPayslipsTab record={record} />
    </BoardMemberRecordFrame>
  );
}
