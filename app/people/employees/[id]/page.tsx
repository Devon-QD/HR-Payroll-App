import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { type OverflowMenuItem } from "@/src/components/overflow-menu";
import { EmployeeEmploymentPulse } from "@/src/modules/hr/components/employee-employment-pulse";
import { EmployeeLifecycleHashRedirect } from "@/src/modules/hr/components/employee-lifecycle-hash-redirect";
import { EmployeeOverviewAttention } from "@/src/modules/hr/components/employee-overview-attention";
import { buildEmployeeOverviewAttentionItems } from "@/src/modules/hr/components/employee-overview-attention-items";
import { EmployeeOverviewMoreActions } from "@/src/modules/hr/components/employee-overview-more-actions";
import { EmployeeProfile } from "@/src/modules/hr/components/employee-profile";
import { EmployeeQuickActions } from "@/src/modules/hr/components/employee-quick-actions";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { EmployeeTimelinePanel } from "@/src/modules/hr/components/employee-timeline-panel";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { getEmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { getEmployeeTimeline } from "@/src/modules/hr/data/get-employee-timeline";
import { getSelfServiceProfileExtras } from "@/src/modules/hr/data/get-self-service-profile-extras";
import { resolveEmployeeProfileAccess } from "@/src/modules/hr/data/require-people-access";
import { suggestMissingEmployeeFileItems } from "@/src/modules/hr/lib/compliance-packs";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import {
  employeeHeaderBadgeLabel,
  resolveEmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";
import { employeeLifecycleHref } from "@/src/modules/hr/lib/employee-lifecycle-href";
import {
  isFullEmployee,
  requiresEmployeeFile,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";
import { getEmployeeLifecycleCases } from "@/src/modules/hr/services/employee-lifecycle-cases";

export const metadata: Metadata = {
  title: "Employee Overview",
};

export const dynamic = "force-dynamic";

type EmployeePageProps = {
  params: Promise<{
    id: string;
  }>;
};

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function isOpenLifecycleStatus(status: string): boolean {
  return status !== "COMPLETED" && status !== "CANCELLED";
}

export default async function EmployeePage({ params }: EmployeePageProps) {
  const { id } = await params;
  const access = await resolveEmployeeProfileAccess(id);

  const [
    employee,
    chrome,
    extras,
    checklist,
    lifecycle,
    activeContractCount,
    contracts,
    timeline,
    leaveWorkflowAssignment,
  ] = await Promise.all([
    getEmployeeProfile(id),
    getEmployeeEntityChrome(id),
    getSelfServiceProfileExtras(id),
    access.canManage ? getEmployeeFileChecklist(id) : Promise.resolve(null),
    access.canManage
      ? getEmployeeLifecycleCases(id)
      : Promise.resolve({ onboarding: [], offboarding: [] }),
    access.canManage
      ? prisma.employmentContract.count({
          where: {
            employeeId: id,
            isCurrent: true,
            status: "ACTIVE",
          },
        })
      : Promise.resolve(0),
    access.canManage
      ? prisma.employmentContract.findMany({
          where: { employeeId: id },
          orderBy: [{ isCurrent: "desc" }, { updatedAt: "desc" }],
          select: {
            id: true,
            status: true,
            isCurrent: true,
          },
        })
      : Promise.resolve([]),
    getEmployeeTimeline(id),
    access.canManage
      ? getEmployeeLeaveWorkflowAssignment(id)
      : Promise.resolve(null),
  ]);

  if (!employee || !chrome) {
    notFound();
  }

  const currentContractId =
    contracts.find((row) => row.isCurrent)?.id ??
    employee.currentContract?.id ??
    null;

  const showFileCompleteness =
    access.canManage &&
    requiresEmployeeFile(employee.workforceCategory) &&
    checklist != null;
  const showEmployeeFile = requiresEmployeeFile(employee.workforceCategory);
  const fullEmployee = isFullEmployee(employee.workforceCategory);

  const suggestions =
    access.canManage && checklist
      ? suggestMissingEmployeeFileItems({
          hasActiveContract: activeContractCount > 0,
          checklistMissingLabels: checklist.missingLabels,
          openUpdateRequestCount: 0,
        })
      : [];

  const categoryBadge = workforceCategoryBadgeLabel(employee.workforceCategory);
  const leadershipRole = resolveEmployeeLeadershipRole({
    positionTitle: employee.position?.title ?? null,
    reportsToPositionId: employee.position?.reportsToPositionId ?? null,
    directReportCount: employee.position?.directReportCount ?? 0,
  });
  const boardMember = employee.workforceCategory === "BOARD";

  const canManageAccess =
    access.capabilities.canAny(
      "administration.manage",
      "identity.user.update",
      "identity.role.manage",
    ) && Boolean(employee.userId);

  const base = `/people/employees/${employee.id}`;
  const documentsHref = `${base}/documents`;
  const contractHref = employee.currentContract
    ? `${base}/contracts/${employee.currentContract.id}`
    : null;
  const probation = resolveProbationStatus(
    employee.currentContract?.probationEndDate ?? null,
  );

  const attentionItems = access.canManage
    ? buildEmployeeOverviewAttentionItems({
        employeeId: id,
        fileCompleteness: showFileCompleteness
          ? {
              completeCount: checklist!.completeCount,
              totalCount: checklist!.totalCount,
              isComplete: checklist!.isComplete,
              missingLabels: checklist!.missingLabels,
            }
          : null,
        probation,
        lifecycle: {
          onboardingOpen: lifecycle.onboarding.filter((row) =>
            isOpenLifecycleStatus(row.status),
          ).length,
          offboardingOpen: lifecycle.offboarding.filter((row) =>
            isOpenLifecycleStatus(row.status),
          ).length,
        },
        suggestions,
        documentsHref,
        contractHref,
      })
    : [];

  const overflowItems: OverflowMenuItem[] = [];
  if (access.canManage) {
    overflowItems.push({
      key: "edit",
      label: "Edit",
      href: `${base}/edit`,
    });
  }
  if (canManageAccess && employee.userId) {
    overflowItems.push({
      key: "manage-access",
      label: "Manage access",
      href: `/administration/access/users/${employee.userId}#assign-role`,
    });
  }
  if (access.capabilities.can("leave.manage") && !boardMember) {
    overflowItems.push({
      key: "request-leave",
      label: "Request leave for this person",
      href: `/people/leave/new?employeeId=${employee.id}`,
    });
  }
  if (access.canManage) {
    overflowItems.push({
      key: "new-contract",
      label: "New contract",
      href: `${base}/contracts/new`,
    });
    if (showEmployeeFile) {
      overflowItems.push({
        key: "upload",
        label: "Upload to file",
        href: `${documentsHref}#checklist`,
      });
    }
    if (fullEmployee) {
      overflowItems.push({
        key: "appraisals",
        label: "Appraisals",
        href: `${base}/appraisals`,
        separatorBefore: true,
      });
      overflowItems.push({
        key: "job-description",
        label: "Job description",
        href: `${base}/job-description`,
      });
    }
  }

  const headerActions = access.canManage ? (
    <EmployeeOverviewMoreActions
      employeeId={employee.id}
      items={overflowItems}
      leaveWorkflowAssignment={leaveWorkflowAssignment}
    />
  ) : undefined;

  const profileBody = (
    <>
      {access.canManage ? (
        <EmployeeLifecycleHashRedirect employeeId={id} />
      ) : null}

      <EmployeeOverviewAttention items={attentionItems} />

      <EmployeeEmploymentPulse
        employee={employee}
        supervisor={extras.supervisor}
        canManage={access.canManage}
        leaveWorkflowAssignment={leaveWorkflowAssignment}
        showPayAmounts={
          access.canManage ||
          access.capabilities.canAny(
            "payroll.view",
            "payroll.setup",
            "payroll.manage",
          )
        }
      />

      <EmployeeProfile
        employee={employee}
        canManage={access.canManage}
        canManageAccess={access.capabilities.canAny(
          "administration.manage",
          "identity.user.update",
          "identity.role.manage",
        )}
        showPeopleNav={access.showPeopleNav}
        isOwnProfile={access.isOwnProfile}
        supervisor={extras.supervisor}
        embedded
        recordOnly
      />

      <EmployeeTimelinePanel
        events={timeline.events}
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
        stickyActions
        quickActions={
          <EmployeeQuickActions
            employeeId={id}
            canManage={access.canManage}
            canRequestLeave={access.capabilities.can("leave.request")}
            currentContractId={currentContractId}
            showEmployeeFile={showEmployeeFile}
          />
        }
      />
    </>
  );

  if (access.showPeopleNav) {
    return (
      <EmployeeSectionChrome
        chrome={chrome}
        current="profile"
        actions={headerActions}
        badge={
          boardMember ? (
            <Badge variant="secondary">Board member</Badge>
          ) : (
            <Badge variant="outline">
              {employeeHeaderBadgeLabel(
                leadershipRole,
                employee.position?.title ??
                  employee.currentContract?.positionTitle,
              )}
            </Badge>
          )
        }
        status={
          <div className="flex flex-wrap items-center gap-2">
            {categoryBadge ? (
              <Badge variant="secondary">{categoryBadge}</Badge>
            ) : null}
            <Badge variant="outline">
              {label(employee.employmentStatus)}
            </Badge>
            <Badge variant="outline">{label(employee.employmentType)}</Badge>
          </div>
        }
      >
        {profileBody}
      </EmployeeSectionChrome>
    );
  }

  return profileBody;
}
