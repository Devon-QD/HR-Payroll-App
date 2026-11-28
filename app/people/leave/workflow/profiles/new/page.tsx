import type { Metadata } from "next";

import { LeaveWorkflowProfileForm } from "@/src/modules/hr/components/leave-workflow-profile-form";
import { getLeaveWorkflowProfileFormPageData } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "New leave workflow profile",
};

export const dynamic = "force-dynamic";

export default async function NewLeaveWorkflowProfilePage() {
  await requireLeaveManageAccess();
  const data = await getLeaveWorkflowProfileFormPageData();

  return <LeaveWorkflowProfileForm data={data} />;
}
