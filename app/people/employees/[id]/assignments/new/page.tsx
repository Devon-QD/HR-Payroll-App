import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { EmployeeAssignmentForm } from "@/src/modules/hr/components/employee-assignment-form";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { JobChangeForm } from "@/src/modules/hr/components/job-change-form";
import { getAssignmentFormData } from "@/src/modules/hr/data/get-employee-assignments";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getJobChangeForm } from "@/src/modules/hr/data/get-job-changes";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { isDay, isJobChangeKind } from "@/src/modules/hr/lib/job-change";

export const metadata: Metadata = {
  title: "Change position",
};

export const dynamic = "force-dynamic";

/**
 * Someone with no position yet is placed straight away. Anyone who has one
 * gets a planned change: checked, approved, and in effect on its own day.
 */
export default async function NewEmployeeAssignmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ position?: string; kind?: string; from?: string; to?: string }>;
}) {
  await requirePeopleManageAccess();
  const [{ id }, start, organizationId] = await Promise.all([params, searchParams, requireSessionOrganizationId()]);
  await redirectBoardMemberRecord(id);

  const employee = await prisma.employee.findFirst({ where: { id, organizationId }, select: { positionId: true } });
  if (!employee) notFound();

  if (!employee.positionId) {
    const { history, departments } = await getAssignmentFormData(id);
    if (!history) notFound();
    return <EmployeeAssignmentForm history={history} departments={departments} />;
  }

  const [data, chrome] = await Promise.all([getJobChangeForm(organizationId, id), getEmployeeEntityChrome(id)]);
  if (!data || !chrome) notFound();
  const department = data.departments.find((d) => d.positions.some((p) => p.id === start.position));
  return (
    <EmployeeSectionChrome chrome={chrome} current="profile" section="Change position">
      <JobChangeForm
        data={data}
        start={{
          ...(department ? { departmentId: department.id, positionId: String(start.position) } : {}),
          ...(isJobChangeKind(start.kind) ? { kind: start.kind } : {}),
          ...(isDay(String(start.from ?? "")) ? { effectiveFrom: String(start.from) } : {}),
          ...(isDay(String(start.to ?? "")) ? { effectiveTo: String(start.to) } : {}),
        }}
      />
    </EmployeeSectionChrome>
  );
}
