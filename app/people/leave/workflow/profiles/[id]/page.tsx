import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LeaveWorkflowProfileForm } from "@/src/modules/hr/components/leave-workflow-profile-form";
import { getLeaveWorkflowProfileFormPageData } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Edit leave workflow profile",
};

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditLeaveWorkflowProfilePage({
  params,
}: PageProps) {
  await requireLeaveManageAccess();
  const { id } = await params;
  const data = await getLeaveWorkflowProfileFormPageData(id);

  if (!data.profile) {
    notFound();
  }

  return <LeaveWorkflowProfileForm data={data} />;
}
