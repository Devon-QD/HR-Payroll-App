import { redirect } from "next/navigation";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

type EmployeePayrollRedirectProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function EmployeePayrollRedirect({
  params,
}: EmployeePayrollRedirectProps) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  redirect(`/payroll/employees/${id}`);
}
