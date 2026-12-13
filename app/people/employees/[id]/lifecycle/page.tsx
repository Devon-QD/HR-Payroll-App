import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { OnboardingStandingCard } from "@/src/modules/hr/components/onboarding-standing-card";
import { getOnboardingStanding } from "@/src/modules/hr/data/get-onboarding-standing";
import { PersonPoliciesCard } from "@/src/modules/signoff/components/person-policies-card";
import { EmployeeReadinessCard } from "@/src/modules/hr/components/employee-readiness-card";
import { EmployeeLifecyclePanel } from "@/src/modules/hr/components/employee-lifecycle-panel";
import { ExitAccessCard } from "@/src/modules/hr/components/exit-access-card";
import { ExitEquipmentCard } from "@/src/modules/hr/components/exit-equipment-card";
import { ExitHandoverCard } from "@/src/modules/hr/components/exit-handover-card";
import { LifecycleDocumentsCard } from "@/src/modules/hr/components/lifecycle-documents-card";
import { getAssetReach } from "@/src/modules/hr/data/get-asset-reach";
import { listDocuments } from "@/src/modules/hr/services/lifecycle-documents";
import { getExitView } from "@/src/modules/hr/data/get-exit-view";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { resolveEmploymentStartDate } from "@/src/modules/hr/lib/employee-lifecycle-href";
import {
  getLifecycleCaseViews,
  getOwnerOptions,
} from "@/src/modules/hr/data/get-lifecycle-case-views";
import { listTemplates } from "@/src/modules/hr/services/lifecycle-template-admin";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Hire / exit",
};

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function EmployeeLifecyclePage({ params }: PageProps) {
  const viewer = await requirePeopleManageAccess();
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  const organizationId = await requireSessionOrganizationId();

  const [employee, chrome, owners, templates, contracts, readiness, standing, reach] =
    await Promise.all([
      getEmployeeProfile(id),
      getEmployeeEntityChrome(id),
      getOwnerOptions(organizationId),
      listTemplates(organizationId),
      prisma.employmentContract.findMany({
        where: { employeeId: id },
        orderBy: [{ isCurrent: "desc" }, { updatedAt: "desc" }],
        select: {
          id: true,
          status: true,
          isCurrent: true,
        },
      }),
      getEmployeeReadiness(organizationId, id),
      getOnboardingStanding(organizationId, id),
      getAssetReach(),
    ]);

  if (!employee || !chrome) {
    notFound();
  }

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

  const cases = await getLifecycleCaseViews({
    organizationId,
    employeeId: id,
    viewer: { userId: viewer.userId, employeeId: viewer.employeeId },
    readiness,
    owners,
    contracts: { activatableContractId, currentContractId },
  });

  const exit = readiness?.leaving
    ? await getExitView(organizationId, id, viewer)
    : null;

  const documents = await listDocuments(organizationId, id, viewer, reach);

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
      {standing ? (
        <OnboardingStandingCard
          employeeId={id}
          view={standing}
          missing={(readiness?.facts ?? []).filter((fact) => fact.state === "OUTSTANDING").map((fact) => fact.key)}
          leaving={readiness?.leaving ?? false}
        />
      ) : null}
      {standing?.left ? null : <PersonPoliciesCard organizationId={organizationId} employeeId={id} />}
      <EmployeeLifecyclePanel
        employeeId={id}
        cases={cases}
        templates={templates.map(({ id, kind, name }) => ({ id, kind, name }))}
        owners={owners}
        defaultStartDate={defaultStartDate}
        startDateFromContract={Boolean(contractStartIso)}
      />
      {exit ? (
        <>
          <ExitEquipmentCard view={exit} />
          <ExitAccessCard key={exit.login.endsOn ?? "none"} view={exit} />
          <ExitHandoverCard view={exit} />
        </>
      ) : null}
      <LifecycleDocumentsCard employeeId={id} documents={documents} equipment={reach != null} mayIssue={viewer.employeeId !== id} />
    </EmployeeSectionChrome>
  );
}
