import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LeaveWorkspace } from "@/src/modules/hr/components/leave-workspace";
import { getLeaveHub } from "@/src/modules/hr/data/get-leave-hub";
import { parseLeaveListFilters } from "@/src/modules/hr/lib/leave-list-filters";
import { getLeaveApprovalsQueue } from "@/src/modules/workflow/data/get-leave-approvals-queue";
import { getLeaveQueueContext } from "@/src/modules/workflow/data/get-leave-queue-context";
import { getVacationForfeitureQueue } from "@/src/modules/hr/data/get-vacation-forfeiture-queue";
import { getVacationForfeitureWarningForEmployee } from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "Leave",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LeavePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [capabilities, params] = await Promise.all([
    getUserCapabilities(),
    searchParams,
  ]);

  // Management workspace — not a personal leave page.
  if (
    !capabilities?.canAny(
      "leave.approve",
      "leave.manage",
      "people.directory.view",
    )
  ) {
    // Self-service users manage their own requests under My Profile.
    if (capabilities?.can("leave.request")) {
      redirect("/me/leave");
    }

    redirect("/");
  }

  const view = params.view === "on-leave" ? "on-leave" : "default";
  const filters = parseLeaveListFilters(params);
  const organizationId = capabilities.can("leave.manage") ? await getSessionOrganizationId() : null;

  const [hub, queue, vacationForfeitureWarning, vacationForfeitureQueue] = await Promise.all([
    getLeaveHub(filters),
    capabilities.canAny("leave.approve", "leave.manage") ? getLeaveApprovalsQueue("mine") : null,
    capabilities.employeeId ? getVacationForfeitureWarningForEmployee(capabilities.employeeId) : null,
    organizationId ? getVacationForfeitureQueue(organizationId) : [],
  ]);
  const context = await getLeaveQueueContext(hub.organizationId, queue?.rows.flatMap((row) => row.leaveRequestId ?? []) ?? []);

  return (
    <LeaveWorkspace
      hub={hub}
      filters={filters}
      queue={queue}
      context={context}
      view={view}
      vacationForfeitureWarning={vacationForfeitureWarning}
      vacationForfeitureQueue={vacationForfeitureQueue}
    />
  );
}
