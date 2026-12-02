import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobDescriptionPrintView } from "@/src/modules/hr/components/job-description-print-view";
import { getEmployeeJobDescriptionDocument } from "@/src/modules/hr/data/get-job-descriptions";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Print job description",
};

export const dynamic = "force-dynamic";

export default async function EmployeeJobDescriptionPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePeopleManageAccess();
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  const pack = await getEmployeeJobDescriptionDocument(id);

  if (!pack?.document) {
    notFound();
  }

  return (
    <JobDescriptionPrintView
      document={pack.document}
      employeeName={`${pack.data.employee.firstName} ${pack.data.employee.lastName}`}
      closeHref={`/people/employees/${id}/job-description`}
    />
  );
}
