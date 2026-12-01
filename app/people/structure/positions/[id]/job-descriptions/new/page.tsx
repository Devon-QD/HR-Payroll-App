import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobDescriptionForm } from "@/src/modules/hr/components/job-description-form";
import { getPositionJobDescriptions } from "@/src/modules/hr/data/get-job-descriptions";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const metadata: Metadata = {
  title: "New Job Description",
};

export const dynamic = "force-dynamic";

export default async function NewJobDescriptionPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id } = await params;
  const data = await getPositionJobDescriptions(id);

  if (!data) {
    notFound();
  }

  return (
    <>
      <BreadcrumbRecordName href={`/people/structure/positions/${id}`} name={data.position.title} />
      <JobDescriptionForm
        position={data.position}
        orgOptions={data.orgOptions}
      />
    </>
  );
}
