import { RecordDraftTrail } from "@/src/modules/admin/components/record-draft-trail";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { type OverflowMenuItem } from "@/src/components/overflow-menu";
import { EmployeeLifecycleHashRedirect } from "@/src/modules/hr/components/employee-lifecycle-hash-redirect";
import { EmployeeOverviewAttention } from "@/src/modules/hr/components/employee-overview-attention";
import { buildEmployeeOverviewAttentionItems } from "@/src/modules/hr/components/employee-overview-attention-items";
import { EmployeeOverviewMoreActions } from "@/src/modules/hr/components/employee-overview-more-actions";
import { EmployeeProfile } from "@/src/modules/hr/components/employee-profile";
import { EmployeeSignInNotice } from "@/src/modules/hr/components/employee-sign-in-notice";
import { PersonDeleteSection } from "@/src/modules/hr/components/person-delete-section";
import { RegistryReferencesCard } from "@/src/modules/registry/components/registry-references-card";
import { RecordComments } from "@/src/modules/admin/components/record-comments";
import { getRecordComments } from "@/src/modules/admin/data/get-record-comments";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { resolveEmployeeFieldAccess, withFieldTiers } from "@/src/modules/hr/lib/employee-field-access";
import { getDirectReportsForSupervisor } from "@/src/modules/hr/data/get-team-documents";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { listJobChanges } from "@/src/modules/hr/data/get-job-changes";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { getEmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { resolveEmployeeProfileAccess } from "@/src/modules/hr/data/require-people-access";
import { suggestMissingEmployeeFileItems } from "@/src/modules/hr/lib/compliance-packs";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import {
  employeeHeaderBadgeLabel,
  resolveEmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";
import {
  isFullEmployee,
  requiresEmployeeFile,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";
import { getEmployeeLifecycleCases } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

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
  await redirectBoardMemberRecord(id);
  const access = await resolveEmployeeProfileAccess(id);

  const [
    loadedEmployee,
    chrome,
    checklist,
    lifecycle,
    activeContractCount,
    leaveWorkflowAssignment,
    payrollEnabled,
  ] = await Promise.all([
    getEmployeeProfile(id),
    getEmployeeEntityChrome(id),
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
      ? getEmployeeLeaveWorkflowAssignment(id)
      : Promise.resolve(null),
    isFeatureEnabled("payroll"),
  ]);

  if (!loadedEmployee || !chrome) {
    notFound();
  }

  // Field tiers: personal details for the employee and HR only (in the
  // loader's output, so hidden values never reach the browser).
  const fieldAccess = resolveEmployeeFieldAccess({
    isOwnProfile: access.isOwnProfile,
    canManagePeople: access.canManage,
    canViewPayroll: access.capabilities.canAny("payroll.view", "payroll.manage"),
    isDirectManager: access.capabilities.employeeId
      ? (await getDirectReportsForSupervisor(access.capabilities.employeeId)).some((report) => report.employeeId === id)
      : false,
  });
  const employee = withFieldTiers(loadedEmployee, fieldAccess);
  const organizationId = await getSessionOrganizationId();
  const jobChanges = access.canManage && organizationId ? (await listJobChanges(organizationId, id)).filter((change) => change.open) : [];
  const comments = organizationId
    ? await getRecordComments(organizationId, "EMPLOYEE", id, {
        userId: access.capabilities.userId,
        employeeId: access.capabilities.employeeId ?? null,
        can: (code) => access.capabilities.can(code),
      })
    : null;

  // Registry references: the person, their contracts and recurring pay items.
  const [linkedContracts, linkedPayItems] = organizationId
    ? await Promise.all([
        prisma.employmentContract.findMany({
          where: { employeeId: id },
          select: { id: true, contractNumber: true },
          orderBy: { startDate: "desc" },
          take: 50,
        }),
        prisma.employeePayrollRecurringItem.findMany({
          where: { employeeId: id, organizationId },
          select: { id: true, definition: { select: { name: true } } },
          take: 50,
        }),
      ])
    : [[], []];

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
    undefined,
    Boolean(employee.currentContract?.probationConfirmedOn),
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

  // Pay is never on the Overview: say where this viewer can find it.
  const payTabs = [
    access.canManage && !boardMember ? "Contracts" : null,
    payrollEnabled &&
    access.capabilities.canAny("payroll.view", "payroll.setup", "payroll.manage")
      ? "Payroll"
      : null,
  ].filter((value): value is string => Boolean(value));

  const profileBody = (
    <>
      {access.canManage ? (
        <EmployeeLifecycleHashRedirect employeeId={id} />
      ) : null}

      <EmployeeOverviewAttention items={attentionItems} />

      {access.canManage ? (
        <EmployeeSignInNotice
          employeeId={employee.id}
          workforceCategory={employee.workforceCategory}
          userId={employee.userId}
          organizationId={organizationId}
        />
      ) : null}

      <EmployeeProfile
        employee={employee}
        canManage={access.canManage}
        leaveWorkflowAssignment={leaveWorkflowAssignment}
        jobChanges={jobChanges}
        payTabsLabel={payTabs.length > 0 ? payTabs.join(" and ") : null}
        hasHistoryTab={employee.workforceCategory !== "BOARD"}
        fieldAccess={fieldAccess}
      />
      <div className="mt-6">
        <RegistryReferencesCard
          target={{ type: "EMPLOYEE", id: employee.id, label: `${employee.firstName} ${employee.lastName}` }}
          returnTo={`/people/employees/${employee.id}`}
          extraTargets={[
            ...linkedContracts.map((contract) => ({
              type: "CONTRACT" as const,
              id: contract.id,
              via: contract.contractNumber ? `contract ${contract.contractNumber}` : "a contract",
            })),
            ...linkedPayItems.map((item) => ({
              type: "PAYROLL_RECURRING_ITEM" as const,
              id: item.id,
              via: item.definition.name,
            })),
          ]}
        />
      </div>
      {access.canManage && organizationId ? (
        <RecordDraftTrail organizationId={organizationId} kind="EMPLOYEE" recordId={employee.id} />
      ) : null}
      {comments ? <RecordComments data={comments} /> : null}
      {access.canManage && organizationId ? (
        <PersonDeleteSection
          employeeId={employee.id}
          organizationId={organizationId}
          viewer={access.capabilities}
        />
      ) : null}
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
