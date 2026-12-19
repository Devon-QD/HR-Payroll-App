import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PerformanceAppraisalRatingForm } from "@/src/modules/hr/components/performance-appraisal-rating-form";
import { getPerformanceAppraisalProfile } from "@/src/modules/hr/data/get-performance-appraisals";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Enter appraisal ratings",
};

export const dynamic = "force-dynamic";

export default async function EditPerformanceAppraisalPage({
  params,
}: {
  params: Promise<{
    id: string;
    appraisalId: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id, appraisalId } = await params;

  await requireEmployeeInSessionOrganization(id);

  const appraisal = await getPerformanceAppraisalProfile(id, appraisalId);

  if (!appraisal) {
    notFound();
  }

  // Round appraisals have their own page (confidential, role-aware).
  if (appraisal.roundStage) {
    redirect(`/appraisals/${appraisal.id}`);
  }

  if (appraisal.status !== "DRAFT" && appraisal.status !== "IN_PROGRESS") {
    redirect(`/people/employees/${id}/appraisals/${appraisalId}`);
  }

  return (
    <>
      <BreadcrumbRecordName href={`/people/employees/${id}/appraisals/${appraisalId}`} name={appraisal.title} />
      <PerformanceAppraisalRatingForm appraisal={appraisal} />
    </>
  );
}
