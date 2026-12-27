import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PersonStageCard } from "@/src/modules/hr/components/person-stage-card";
import { PersonToDoCard } from "@/src/modules/hr/components/person-to-do-card";
import { getPersonToDos } from "@/src/modules/hr/data/get-person-to-dos";
import { isNewStarter, personStage } from "@/src/modules/hr/lib/person-to-do";
import { todayIsoDate } from "@/src/lib/today";
import { getOnboardingStanding } from "@/src/modules/hr/data/get-onboarding-standing";
import { PersonPoliciesCard } from "@/src/modules/signoff/components/person-policies-card";
import { EmployeeLifecyclePanel } from "@/src/modules/hr/components/employee-lifecycle-panel";
import { ExitAccessCard } from "@/src/modules/hr/components/exit-access-card";
import { StarterEquipmentCard } from "@/src/modules/assets/components/starter-equipment-card";
import { listSetAsideFor } from "@/src/modules/assets/data/get-set-aside";
import { STARTER_CASE_STATUSES } from "@/src/modules/assets/lib/set-aside";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { ExitEquipmentCard } from "@/src/modules/hr/components/exit-equipment-card";
import { FinalPayCard } from "@/src/modules/payroll/components/final-pay-card";
import { getFinalPayCard } from "@/src/modules/payroll/data/get-final-pay";
import { ExitHandoverCard } from "@/src/modules/hr/components/exit-handover-card";
import { LifecycleDocumentsCard } from "@/src/modules/hr/components/lifecycle-documents-card";
import { getAssetReach } from "@/src/modules/hr/data/get-asset-reach";
import { listDocuments } from "@/src/modules/hr/services/lifecycle-documents";
import { getCelebrations } from "@/src/modules/appearance/data/get-celebrations";
import { FullySetUpNote } from "@/src/modules/hr/components/fully-set-up-note";
import { getFullySetUp } from "@/src/modules/hr/data/get-fully-set-up";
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
  title: "Joining and leaving",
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

  const [cases, toDos, exit, documents, starter, finalPay, setUp] = await Promise.all([
    getLifecycleCaseViews({
      organizationId,
      employeeId: id,
      viewer: { userId: viewer.userId, employeeId: viewer.employeeId },
      readiness,
      owners,
      contracts: { activatableContractId, currentContractId },
    }),
    getPersonToDos(organizationId, employee, viewer),
    readiness?.leaving ? getExitView(organizationId, id, viewer) : Promise.resolve(null),
    listDocuments(organizationId, id, viewer, reach),
    // Equipment kept for a starter: for people who can reach assets.
    reach != null
      ? Promise.all([
          listSetAsideFor(organizationId, id, reach.where),
          prisma.employeeOnboardingCase.count({ where: { organizationId, employeeId: id, status: { in: [...STARTER_CASE_STATUSES] } } }),
          getInventoryAccess(),
        ]).then(([kept, open, inv]) => (kept.length > 0 || open > 0 ? { kept, canIssueStock: Boolean(inv?.can("inventory.issue")) } : null))
      : Promise.resolve(null),
    readiness?.leaving && viewer.employeeId !== id ? getFinalPayCard(organizationId, id, viewer) : Promise.resolve(null),
    readiness?.leaving
      ? Promise.resolve(null)
      : getCelebrations(organizationId, viewer.userId).then(({ on }) => (on ? getFullySetUp(organizationId, id) : null)),
  ]);

  const contractStartIso = employee.currentContract?.startDate ?? null;
  const defaultStartDate = resolveEmploymentStartDate({
    hireDate: employee.hireDate,
    contractStartDate: contractStartIso,
  });

  const today = todayIsoDate();
  const joining = cases.find((row) => row.kind === "onboarding");
  const leaving = cases.find((row) => row.kind === "offboarding");
  const day = (value: string | null | undefined) => value?.slice(0, 10) ?? null;
  const contract = employee.currentContract;
  const stage = personStage({
    today,
    employmentStatus: employee.employmentStatus,
    hireDate: day(employee.hireDate),
    leaving: leaving ? { lastDay: day(leaving.date) } : null,
    joining: joining ? { firstDay: day(joining.date) } : null,
    probation: contract ? { endsOn: day(contract.probationEndDate), confirmed: Boolean(contract.probationConfirmedOn) } : null,
  });
  const templatesFor = (kind: "onboarding" | "offboarding") =>
    templates.filter((row) => row.kind === kind).map(({ id, name }) => ({ id, name }));

  return (
    <EmployeeSectionChrome chrome={chrome} current="joining">
      {setUp && !joining && !leaving ? <FullySetUpNote name={employee.preferredName?.trim() || employee.firstName} teams={setUp.teams} /> : null}
      {standing ? (
        <PersonStageCard
          stage={stage}
          standing={standing}
          onboarding={{
            employeeId: id,
            missing: (readiness?.facts ?? []).filter((fact) => fact.state === "OUTSTANDING").map((fact) => fact.key),
            templates: templatesFor("onboarding"),
            startDate: day(defaultStartDate),
            newStarter: isNewStarter(day(defaultStartDate), today),
          }}
          exitTemplates={templatesFor("offboarding")}
        />
      ) : null}
      {toDos ? <PersonToDoCard toDos={toDos} /> : null}
      {finalPay ? <FinalPayCard view={finalPay} /> : null}
      <EmployeeLifecyclePanel employeeId={id} cases={cases} owners={owners} />
      {starter ? <StarterEquipmentCard employeeId={id} kept={starter.kept} canIssueStock={starter.canIssueStock} /> : null}
      {exit ? (
        <>
          <ExitEquipmentCard view={exit} />
          <ExitAccessCard key={exit.login.endsOn ?? "none"} view={exit} />
          <ExitHandoverCard view={exit} />
        </>
      ) : null}
      {standing?.left ? null : <PersonPoliciesCard organizationId={organizationId} employeeId={id} />}
      <LifecycleDocumentsCard employeeId={id} documents={documents} equipment={reach != null} mayIssue={viewer.employeeId !== id} />
    </EmployeeSectionChrome>
  );
}
