import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { countEmployeeOpenCustody } from "@/src/modules/assets/lib/employee-open-custody";
import { getEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { EmployeeReadinessCard } from "@/src/modules/hr/components/employee-readiness-card";
import { EmployeeLifecyclePanel } from "@/src/modules/hr/components/employee-lifecycle-panel";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { resolveEmploymentStartDate } from "@/src/modules/hr/lib/employee-lifecycle-href";
import { getEmployeeLifecycleCases } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Hire / exit",
};

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

function mapLifecycleTasks(
  tasks: {
    id: string;
    code: string;
    label: string;
    status: string;
    dueAt: Date | null;
    assigneeUserId: string | null;
    assignee: { firstName: string; lastName: string } | null;
    notes: string | null;
  }[],
) {
  return tasks.map((task) => ({
    id: task.id,
    code: task.code,
    label: task.label,
    status: task.status,
    dueAt: task.dueAt?.toISOString() ?? null,
    assigneeUserId: task.assigneeUserId,
    assigneeName: task.assignee
      ? `${task.assignee.firstName} ${task.assignee.lastName}`.trim()
      : null,
    notes: task.notes,
  }));
}

function progressPercent(tasks: { status: string }[]): number {
  return Math.round(
    (tasks.filter(
      (task) => task.status === "COMPLETED" || task.status === "SKIPPED",
    ).length /
      Math.max(tasks.length, 1)) *
      100,
  );
}

export default async function EmployeeLifecyclePage({ params }: PageProps) {
  await requirePeopleManageAccess();
  const { id } = await params;
  await redirectBoardMemberRecord(id);

  const [employee, chrome, lifecycle, contracts, assetsEnabled, readiness] =
    await Promise.all([
      getEmployeeProfile(id),
      getEmployeeEntityChrome(id),
      getEmployeeLifecycleCases(id),
      prisma.employmentContract.findMany({
        where: { employeeId: id },
        orderBy: [{ isCurrent: "desc" }, { updatedAt: "desc" }],
        select: {
          id: true,
          status: true,
          isCurrent: true,
        },
      }),
      isFeatureEnabled("assets"),
      requireSessionOrganizationId().then((organizationId) =>
        getEmployeeReadiness(organizationId, id),
      ),
    ]);

  if (!employee || !chrome) {
    notFound();
  }

  const openCustodyCount = assetsEnabled
    ? await countEmployeeOpenCustody(id)
    : 0;

  const activatableContractId =
    contracts.find((row) =>
      ["DRAFT", "APPROVED", "AWAITING_SIGNATURE", "PENDING_APPROVAL"].includes(
        row.status,
      ),
    )?.id ?? null;
  const currentContractId =
    contracts.find((row) => row.isCurrent)?.id ??
    employee.currentContract?.id ??
    null;

  const contractStartIso = employee.currentContract?.startDate ?? null;
  const defaultStartDate = resolveEmploymentStartDate({
    hireDate: employee.hireDate,
    contractStartDate: contractStartIso,
  });

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="profile"
      section="Hire / exit"
    >
      {readiness ? (
        <EmployeeReadinessCard facts={readiness.facts} leaving={readiness.leaving} />
      ) : null}
      <EmployeeLifecyclePanel
        employeeId={id}
        canManage
        activatableContractId={activatableContractId}
        currentContractId={currentContractId}
        openCustodyCount={openCustodyCount}
        defaultStartDate={defaultStartDate}
        startDateFromContract={Boolean(contractStartIso)}
        onboarding={lifecycle.onboarding.map((row) => ({
          id: row.id,
          status: row.status,
          caseNumber: row.caseNumber,
          caseType: row.caseType,
          progressPercent: progressPercent(row.tasks),
          tasks: mapLifecycleTasks(row.tasks),
        }))}
        offboarding={lifecycle.offboarding.map((row) => ({
          id: row.id,
          status: row.status,
          caseNumber: row.caseNumber,
          reasonCode: row.reasonCode,
          reason: row.reason,
          progressPercent: progressPercent(row.tasks),
          tasks: mapLifecycleTasks(row.tasks),
        }))}
      />
    </EmployeeSectionChrome>
  );
}
