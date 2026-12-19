import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { EmployeeQuickActions } from "@/src/modules/hr/components/employee-quick-actions";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { EmploymentHistoryView } from "@/src/modules/hr/components/employment-history-view";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeTimeline } from "@/src/modules/hr/data/get-employee-timeline";
import { resolveEmployeeProfileAccess } from "@/src/modules/hr/data/require-people-access";
import { getDirectReportsForSupervisor } from "@/src/modules/hr/data/get-team-documents";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Employee history",
};

export const dynamic = "force-dynamic";

/**
 * Employee → History: employment bar with key dates, what's coming up, and
 * every activity event, each linking to where it lives.
 */
export default async function EmployeeHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireEmployeeInSessionOrganization(id);
  await redirectBoardMemberRecord(id);
  const access = await resolveEmployeeProfileAccess(id);

  const viewerEmployeeId = access.capabilities.employeeId;
  // Only decides anything when the viewer is neither the person nor HR.
  const directManagerCheck = viewerEmployeeId && !access.isOwnProfile && !access.canManage
    ? getDirectReportsForSupervisor(viewerEmployeeId).then((reports) =>
        reports.some((report) => report.employeeId === id),
      )
    : Promise.resolve(false);
  const [employee, chrome, timeline, currentContract, isDirectManager] = await Promise.all([
    getEmployeeProfile(id),
    getEmployeeEntityChrome(id),
    // Only the timeline waits for the reporting-line check.
    directManagerCheck.then((isDirectManager) => getEmployeeTimeline(id, { isDirectManager })),
    access.canManage
      ? prisma.employmentContract.findFirst({
          where: { employeeId: id, isCurrent: true },
          orderBy: { updatedAt: "desc" },
          select: { id: true },
        })
      : Promise.resolve(null),
    directManagerCheck,
  ]);

  if (!employee || !chrome) {
    notFound();
  }
  // Board members are payroll-only: no HR history tab.
  if (employee.workforceCategory === "BOARD") {
    redirect(`/people/employees/${id}`);
  }

  return (
    <EmployeeSectionChrome chrome={chrome} current="history">
      <EmploymentHistoryView
        timeline={timeline}
        viewer={{
          isSelf: access.isOwnProfile,
          seesLeaveBalance: access.canManage || isDirectManager || access.isOwnProfile,
          seesRenewalDecision:
            !access.isOwnProfile && (access.canManage || isDirectManager || access.capabilities.can("contracts.manage")),
        }}
        actions={
          <EmployeeQuickActions
            employeeId={id}
            canManage={access.canManage}
            canRequestLeave={access.capabilities.can("leave.request")}
            currentContractId={currentContract?.id ?? employee.currentContract?.id ?? null}
            showEmployeeFile={requiresEmployeeFile(employee.workforceCategory)}
          />
        }
      />
    </EmployeeSectionChrome>
  );
}
