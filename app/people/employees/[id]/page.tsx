import { RecordDraftTrail } from "@/src/modules/admin/components/record-draft-trail";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLeaveYouCanTake } from "@/src/modules/hr/data/get-leave-you-can-take";
import { CurrentContractYearLeave } from "@/src/modules/hr/components/current-contract-year-leave";
import {
  getContractLeaveBalances,
  getCurrentContractLeaveEntitlementData,
} from "@/src/modules/hr/data/get-contract-leave-balances";
import { getMyLeaveYearUsage } from "@/src/modules/hr/data/get-my-leave-year-usage";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { type OverflowMenuItem } from "@/src/components/overflow-menu";
import { EmployeeLifecycleHashRedirect } from "@/src/modules/hr/components/employee-lifecycle-hash-redirect";
import { EmployeeOverviewMoreActions } from "@/src/modules/hr/components/employee-overview-more-actions";
import { EmployeeProfile } from "@/src/modules/hr/components/employee-profile";
import { EmployeeSignInNotice } from "@/src/modules/hr/components/employee-sign-in-notice";
import { PersonToDoLine } from "@/src/modules/hr/components/person-to-do-card";
import { getPersonToDos } from "@/src/modules/hr/data/get-person-to-dos";
import { hasLeft } from "@/src/modules/hr/lib/registration";
import { PersonDeleteSection } from "@/src/modules/hr/components/person-delete-section";
import { RegistryReferencesCard } from "@/src/modules/registry/components/registry-references-card";
import { RecordComments } from "@/src/modules/admin/components/record-comments";
import { getRecordComments } from "@/src/modules/admin/data/get-record-comments";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { resolveEmployeeFieldAccess, withFieldTiers } from "@/src/modules/hr/lib/employee-field-access";
import { getDirectReportsForSupervisor } from "@/src/modules/hr/data/get-team-documents";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { celebrationsAllowed } from "@/src/modules/appearance/data/get-celebrations";
import { listJobChanges } from "@/src/modules/hr/data/get-job-changes";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { getAssignmentCorrection } from "@/src/modules/hr/data/get-assignment-correction";
import { canAccessReport, findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { getEmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { resolveEmployeeProfileAccess } from "@/src/modules/hr/data/require-people-access";
import {
  employeeHeaderBadgeLabel,
  resolveEmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";
import {
  isFullEmployee,
  requiresEmployeeFile,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Employee overview",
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

export default async function EmployeePage({ params }: EmployeePageProps) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  const access = await resolveEmployeeProfileAccess(id);

  const viewerEmployeeId = access.capabilities.employeeId;
  const [
    loadedEmployee,
    chrome,
    leaving,
    leaveWorkflowAssignment,
    payrollEnabled,
    isDirectManager,
    organizationId,
  ] = await Promise.all([
    getEmployeeProfile(id),
    getEmployeeEntityChrome(id),
    access.canManage
      ? prisma.employeeOffboardingCase.count({
          where: { employeeId: id, status: { in: ["OPEN", "CLEARED"] } },
        })
      : Promise.resolve(0),
    access.canManage
      ? getEmployeeLeaveWorkflowAssignment(id)
      : Promise.resolve(null),
    isFeatureEnabled("payroll"),
    // Field tiers: personal details for the employee and HR only (in the
    // loader's output, so hidden values never reach the browser).
    // Only decides anything when the viewer is neither the person nor HR.
    viewerEmployeeId && !access.isOwnProfile && !access.canManage
      ? getDirectReportsForSupervisor(viewerEmployeeId).then((reports) =>
          reports.some((report) => report.employeeId === id),
        )
      : Promise.resolve(false),
    getSessionOrganizationId(),
  ]);

  if (!loadedEmployee || !chrome) {
    notFound();
  }

  const fieldAccess = resolveEmployeeFieldAccess({
    isOwnProfile: access.isOwnProfile,
    canManagePeople: access.canManage,
    canViewPayroll: access.capabilities.canAny("payroll.view", "payroll.manage"),
    isDirectManager,
  });
  // Leave you can take: the person, their reporting officer, and HR.
  const canSeeLeaveCard =
    loadedEmployee.workforceCategory !== "BOARD" &&
    (access.isOwnProfile || isDirectManager || access.canManage || access.capabilities.can("leave.manage"));
  // Everything below needs only the row above: load it in one batch.
  const [
    [leaveYouCanTake, leaveBalances, leaveEntitlement, leaveYearUsage],
    jobChanges,
    assignmentCorrection,
    toDos,
    comments,
    [linkedContracts, linkedPayItems],
  ] = await Promise.all([
    canSeeLeaveCard
      ? Promise.all([
          getLeaveYouCanTake(id),
          getContractLeaveBalances({ employeeId: id }),
          getCurrentContractLeaveEntitlementData(id),
          getMyLeaveYearUsage(id),
        ])
      : Promise.resolve([null, [], null, []] as const),
    access.canManage && organizationId
      ? listJobChanges(organizationId, id).then((changes) => changes.filter((change) => change.open))
      : Promise.resolve([]),
    access.canManage && organizationId && loadedEmployee.workforceCategory !== "BOARD"
      ? getAssignmentCorrection(organizationId, id)
      : Promise.resolve(null),
    access.canManage && organizationId
      ? getPersonToDos(organizationId, loadedEmployee, access.capabilities)
      : Promise.resolve(null),
    organizationId
      ? getRecordComments(organizationId, "EMPLOYEE", id, {
          userId: access.capabilities.userId,
          employeeId: access.capabilities.employeeId ?? null,
          can: (code) => access.capabilities.can(code),
        })
      : Promise.resolve(null),
    // Registry references: the person, their contracts and recurring pay items.
    organizationId
      ? Promise.all([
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
      : Promise.resolve([[], []] as const),
  ]);
  const leaveRequestHref = access.isOwnProfile
    ? "/me/leave/new"
    : access.capabilities.can("leave.manage")
      ? `/people/leave/new?employeeId=${id}`
      : null;
  const employee = withFieldTiers(loadedEmployee, fieldAccess);

  const showEmployeeFile = requiresEmployeeFile(employee.workforceCategory);
  const fullEmployee = isFullEmployee(employee.workforceCategory);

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
  // A private note to someone who helped. Not for someone on their way out.
  if (organizationId && employee.userId && !access.isOwnProfile && !boardMember && leaving === 0 && !hasLeft(employee.employmentStatus) && (await celebrationsAllowed(organizationId))) {
    overflowItems.push({
      key: "say-thanks",
      label: "Say thanks",
      href: `/me/thanks?to=${employee.userId}`,
    });
  }
  if (!boardMember && canAccessReport(access.capabilities, findReportDefinition("leave-register")!.permissions)) {
    overflowItems.push({
      key: "leave-report",
      label: "Leave report",
      href: `/reports/people/leave-register?employee=${employee.id}`,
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
      canStartLeaving={leaving === 0 && !hasLeft(employee.employmentStatus)}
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

      {toDos ? <PersonToDoLine employeeId={id} left={toDos.left} /> : null}

      {access.canManage ? (
        <EmployeeSignInNotice
          employeeId={employee.id}
          workforceCategory={employee.workforceCategory}
          userId={employee.userId}
          organizationId={organizationId}
        />
      ) : null}

      {leaveYouCanTake && leaveBalances.length > 0 ? (
        <div className="mb-6 space-y-2" data-testid="profile-leave">
          {leaveRequestHref ? (
            <div className="flex justify-end">
              <Button nativeButton={false} size="sm" render={<Link href={leaveRequestHref} />}>
                <Plus />
                Request leave
              </Button>
            </div>
          ) : null}
          <CurrentContractYearLeave
            balances={leaveBalances}
            leaveYears={leaveEntitlement?.leaveYears ?? []}
            yearUsage={leaveYearUsage}
            leaveYouCanTake={leaveYouCanTake}
            forSomeoneElse={!access.isOwnProfile}
          />
        </div>
      ) : null}

      <EmployeeProfile
        employee={employee}
        canManage={access.canManage}
        missingShownAbove={toDos != null}
        leaveWorkflowAssignment={leaveWorkflowAssignment}
        jobChanges={jobChanges}
        assignmentCorrection={assignmentCorrection}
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
