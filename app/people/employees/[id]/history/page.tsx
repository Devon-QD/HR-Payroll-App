import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { EmployeeQuickActions } from "@/src/modules/hr/components/employee-quick-actions";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { EmployeeTimelinePanel } from "@/src/modules/hr/components/employee-timeline-panel";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeTimeline } from "@/src/modules/hr/data/get-employee-timeline";
import { resolveEmployeeProfileAccess } from "@/src/modules/hr/data/require-people-access";
import { employeeLifecycleHref } from "@/src/modules/hr/lib/employee-lifecycle-href";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Employee history",
};

export const dynamic = "force-dynamic";

/**
 * Employee → History: the employment span and every activity event (moved
 * off the Overview in round 4 so the Overview shows each fact once).
 */
export default async function EmployeeHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  const access = await resolveEmployeeProfileAccess(id);

  const [employee, chrome, timeline, currentContract] = await Promise.all([
    getEmployeeProfile(id),
    getEmployeeEntityChrome(id),
    getEmployeeTimeline(id),
    access.canManage
      ? prisma.employmentContract.findFirst({
          where: { employeeId: id, isCurrent: true },
          orderBy: { updatedAt: "desc" },
          select: { id: true },
        })
      : Promise.resolve(null),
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
      <EmployeeTimelinePanel
        events={timeline.events}
        limit={null}
        employment={{
          hireDate: employee.hireDate,
          terminationDate: employee.terminationDate,
          contractStartDate: employee.currentContract?.startDate ?? null,
          contractEndDate: employee.currentContract?.endDate ?? null,
          probationEndDate: employee.currentContract?.probationEndDate ?? null,
          leaves: timeline.leaves,
          renewals: timeline.renewals,
          lifecycle: timeline.lifecycle,
          offboardingHref: access.canManage
            ? employeeLifecycleHref(id, "offboarding")
            : null,
        }}
        quickActions={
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
