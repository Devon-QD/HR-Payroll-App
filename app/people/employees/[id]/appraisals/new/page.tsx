import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PerformanceAppraisalForm } from "@/src/modules/hr/components/performance-appraisal-form";
import { getAppraisalCreationData } from "@/src/modules/hr/data/get-performance-appraisals";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "New Performance Appraisal",
};

export const dynamic = "force-dynamic";

export default async function NewPerformanceAppraisalPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id } = await params;

  await redirectBoardMemberRecord(id);
  const data = await getAppraisalCreationData(id);

  if (!data) {
    notFound();
  }

  return <PerformanceAppraisalForm data={data} />;
}
