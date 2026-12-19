import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EmployeeForm } from "@/src/modules/hr/components/employee-form";
import {
  getEmployeeById,
} from "@/src/modules/hr/data/get-employee-form-data";
import { listActiveLeaveWorkflowProfileOptions } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Edit Employee",
};

export const dynamic = "force-dynamic";

type EditEmployeePageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function EditEmployeePage({
  params,
}: EditEmployeePageProps) {
  await requirePeopleManageAccess();

  const { id } = await params;

  await requireEmployeeInSessionOrganization(id);

  const [employee, leaveWorkflowProfiles] = await Promise.all([
    getEmployeeById(id),
    listActiveLeaveWorkflowProfileOptions(),
  ]);

  if (!employee) {
    notFound();
  }

  return (
    <EmployeeForm
      employee={employee}
      leaveWorkflowProfiles={leaveWorkflowProfiles}
    />
  );
}
