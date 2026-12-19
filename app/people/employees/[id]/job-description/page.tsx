import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EmployeeJobDescriptionCard } from "@/src/modules/hr/components/employee-job-description-card";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeJobDescription } from "@/src/modules/hr/data/get-position-job-description-files";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Employee job description",
};

export const dynamic = "force-dynamic";

/** The current job description of the employee's position (uploaded on the position). */
export default async function EmployeeJobDescriptionPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id } = await params;

  await requireEmployeeInSessionOrganization(id);

  await redirectBoardMemberRecord(id);
  const [{ position, file }, chrome] = await Promise.all([getEmployeeJobDescription(id), getEmployeeEntityChrome(id)]);
  if (!chrome) notFound();

  return (
    <EmployeeSectionChrome chrome={chrome} current="job-description">
      <EmployeeJobDescriptionCard
        position={position}
        file={file}
        positionHref={position ? `/people/structure/positions/${position.id}` : null}
        emptyMessage="No job description has been uploaded for this position yet."
      />
    </EmployeeSectionChrome>
  );
}
