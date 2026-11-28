import type { Metadata } from "next";
import { redirect } from "next/navigation";

import type { OverflowMenuItem } from "@/src/components/overflow-menu";
import { ManagerTeamSpace } from "@/src/modules/hr/components/manager-team-space";
import { getManagerTeamSpace } from "@/src/modules/hr/data/get-manager-team-space";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "My team",
};

export const dynamic = "force-dynamic";

export default async function MeTeamPage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) {
    redirect("/");
  }

  const data = await getManagerTeamSpace();

  if (!data || data.reports.length === 0) {
    redirect("/me");
  }

  const overflowItems: OverflowMenuItem[] = [
    {
      key: "team-documents",
      label: "Team documents",
      href: "/people/team-documents",
    },
  ];

  if (data.canApproveLeave) {
    overflowItems.push({
      key: "leave-queue",
      label: "Leave approvals",
      href: "/people/leave",
    });
    overflowItems.push({
      key: "leave-calendar",
      label: "Leave calendar",
      href: "/people/leave/calendar",
    });
  }

  return <ManagerTeamSpace data={data} overflowItems={overflowItems} />;
}
