import type { Metadata } from "next";

import EmployeePayrollPage from "@/app/payroll/employees/[id]/page";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Payroll Setup",
};

export const dynamic = "force-dynamic";

type EmployeeRecordPayrollProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{ year?: string | string[] }>;
};

/**
 * The employee record's Payroll tab. Same page as Payroll → Employees, but
 * served under the People record so the header stays and the HR colour
 * holds while switching tabs. Access is the payroll page's own guard.
 */
export default async function EmployeeRecordPayroll({
  params,
  searchParams,
}: EmployeeRecordPayrollProps) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  return (
    <EmployeePayrollPage
      params={Promise.resolve({ id })}
      searchParams={searchParams}
    />
  );
}
