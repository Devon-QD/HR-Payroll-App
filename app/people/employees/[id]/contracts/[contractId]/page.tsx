import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { getContractPeople } from "@/src/modules/hr/data/get-contract-people";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FileSignature, Route } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { Button } from "@/components/ui/button";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import { QuickFactPerson, SpanBar } from "@/src/components/record/detail";
import { getContractDisplay } from "@/src/modules/employment-config/data/get-contract-display";
import { viewerAccessFor } from "@/src/modules/employment-config/data/load-employment-config";
import {
  EmploymentMilestoneList,
  EmploymentOverviewSections,
  EmploymentQuickFacts,
} from "@/src/modules/employment-config/components/employment-overview";
import { personInitials } from "@/src/lib/person-initials";
import {
  canViewProfilePhoto,
  getProfilePhotoSrc,
} from "@/src/modules/hr/data/profile-photo";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { ContractVersionHistoryTabs } from "@/src/modules/hr/components/contract-version-history-tabs";
import { EmploymentContractDetailActions } from "@/src/modules/hr/components/employment-contract-detail-actions";
import { EmploymentContractLifecyclePanel } from "@/src/modules/hr/components/employment-contract-lifecycle-panel";
import { ContractGratuityPanel } from "@/src/modules/hr/components/contract-gratuity-panel";
import { ContractLeaveYearSummary } from "@/src/modules/hr/components/contract-leave-year-summary";
import { ContractStoredFileVersionHistory } from "@/src/modules/hr/components/stored-file-version-history";
import {
  calculateContractCompensation,
  getEmploymentContractProfile,
} from "@/src/modules/hr/data/get-employment-contracts";
import { getStoredFileVersionChain } from "@/src/modules/hr/lib/stored-file-version-chain";
import { canEditEmploymentContractInPlace } from "@/src/modules/hr/lib/can-edit-employment-contract-in-place";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import {
  resolveProbationStatus,
} from "@/src/modules/hr/lib/contract-probation";
import { canUseRegistryForAuthority } from "@/src/modules/hr/data/can-use-registry-for-authority";
import { DutyCard } from "@/src/modules/hr/components/duty-card";
import { StartDutyButton } from "@/src/modules/hr/components/duty-form";
import { getDutyFor } from "@/src/modules/hr/data/get-duty-sign-offs";
import { dutyViewer } from "@/src/modules/hr/lib/duty-access";
import { mayStart } from "@/src/modules/hr/services/duty-sign-offs";
import { ImpactList } from "@/src/modules/hr/components/impact-list";
import { getContractSeatImpact } from "@/src/modules/hr/data/get-job-changes";
import { getProbationDecisions } from "@/src/modules/hr/data/get-probation-decisions";
import { ProbationDecisionsPanel } from "@/src/modules/hr/components/probation-decisions-panel";
import { probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";
import { isStaffMember } from "@/src/modules/hr/lib/staff-only";
import { todayIsoDate } from "@/src/lib/today";
import { getGratuitySettlementForContract } from "@/src/modules/payroll/data/get-gratuity-settlements";
import { resolveEmployeeContractAccess } from "@/src/modules/hr/data/require-people-access";
import { isEmploymentContractCleanupEligible } from "@/src/modules/hr/lib/expired-contract-cleanup";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export const metadata: Metadata = {
  title: "Employment contract",
};

export const dynamic = "force-dynamic";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export default async function EmploymentContractPage({
  params,
}: {
  params: Promise<{
    id: string;
    contractId: string;
  }>;
}) {
  const { id, contractId } = await params;
  const access = await resolveEmployeeContractAccess(id);
  const [contract, currentUser] = await Promise.all([
    getEmploymentContractProfile(id, contractId),
    getCurrentUser(),
  ]);

  if (!contract) {
    notFound();
  }

  const documentVersions = await getStoredFileVersionChain(contract.storedFileId);

  const savedGratuity = contract.gratuityEligible
    ? await getGratuitySettlementForContract(contractId)
    : null;
  // A planned last day is for HR and payroll until the contract closes, so
  // the employee keeps seeing the figures for the full term.
  const gratuitySettlement =
    savedGratuity?.earlyExit &&
    contract.status === "ACTIVE" &&
    !access.canManage &&
    !access.capabilities.can("payroll.manage")
      ? null
      : savedGratuity;
  const compensation = await calculateContractCompensation({
    ...contract,
    gratuityEligible:
      contract.gratuityEligible && gratuitySettlement?.earlyExit?.choice !== "NONE",
  });
  const canManageGratuity = access.capabilities.can("payroll.manage");
  const isCollected = Boolean(contract.collectedAt);
  const isEmployeeSelf = currentUser?.employeeId === id;
  const probationWarningDays = await getProbationWarningDays(await requireSessionOrganizationId());
  const probationStatus = resolveProbationStatus(
    contract.probationEndDate,
    undefined,
    contract.probationConfirmedOn !== null,
    probationWarningDays,
  );
  // Reasons and planned last days are for HR, never the employee's own view.
  const probationDecisions = access.canManage ? await getProbationDecisions(contract.id) : [];
  const plannedEnd =
    contract.isCurrent
      ? (probationDecisions.find((row) => !row.withdrawn && row.outcome === "END") ?? null)
      : null;
  const canDecideProbation =
    access.canManage &&
    contract.isCurrent &&
    contract.status === "ACTIVE" &&
    isStaffMember(contract.employee.workforceCategory) &&
    contract.probationEndDate !== null &&
    contract.probationConfirmedOn === null &&
    plannedEnd === null;
  const decisionHref = probationDecisionHref(id, contract.id);
  const seatImpact = access.canManage ? await getContractSeatImpact(await requireSessionOrganizationId(), { id: contract.id, employeeId: id }, (code) => access.capabilities.can(code)) : null;
  // Header, Quick Facts and overview follow the published employment
  // configuration for the record's model; field access is applied last.
  const viewerAccess = viewerAccessFor(access.capabilities, id);
  const display = await getContractDisplay({
    contract,
    compensation,
    access: viewerAccess,
  });
  const closeHref = `/people/employees/${id}/contracts/${contract.id}/close`;
  const dutyForm = await getDutyFor(await requireSessionOrganizationId(), { contractId: contract.id });
  const mayStartDuty = dutyForm ? false : await mayStart({ ...dutyViewer(access.capabilities, "CONTRACT"), organizationId: await requireSessionOrganizationId() }, { contractId: contract.id });

  const employeeDisplayName = `${contract.employee.firstName} ${contract.employee.lastName}`;
  const employeePhotoSrc = canViewProfilePhoto(access.capabilities, id)
    ? await getProfilePhotoSrc(id)
    : null;
  // Band subtitle: who the contract is for. The contract number and the
  // employee # live in the quick facts rail (each fact once).
  const headerDescription = access.isSelfService
    ? "Your employment contract"
    : employeeDisplayName;
  const canEditInPlace = canEditEmploymentContractInPlace({
    status: contract.status,
    isCurrent: contract.isCurrent,
    startDate: contract.startDate,
  });
  const canRenew =
    contract.isCurrent ||
    contract.status === "TERMINATED" ||
    contract.status === "EXPIRED" ||
    contract.status === "CANCELLED";
  const headerActions = access.canManage ? (
    <EmploymentContractDetailActions
      employeeId={id}
      contractId={contract.id}
      showMarkCollected={contract.isCurrent && !isCollected}
      editHref={
        canEditInPlace
          ? `/people/employees/${id}/contracts/${contract.id}/edit`
          : null
      }
      amendHref={
        contract.isCurrent
          ? `/people/employees/${id}/contracts/${contract.id}/amend`
          : null
      }
      renewHref={
        canRenew
          ? `/people/employees/${id}/contracts/${contract.id}/renew`
          : null
      }
      probationHref={canDecideProbation ? decisionHref : null}
      closeHref={contract.isCurrent ? closeHref : null}
      cleanupEligible={isEmploymentContractCleanupEligible({
        status: contract.status,
        endDate: contract.endDate
          ? new Date(`${contract.endDate}T00:00:00.000Z`)
          : null,
      })}
    />
  ) : undefined;

  const showPersonLink = access.showPeopleNav;
  const employeeHref = access.isSelfService
    ? "/me"
    : `/people/employees/${contract.employee.id}`;
  const band = (
    <RecordBand
      title={display.title}
      subtitle={headerDescription}
      icon={<FileSignature />}
      chips={
        <>
          {display.chips.map((chip) => (
            <RecordBandChip
              key={chip.key}
              label={chip.label}
              tone={chip.tone}
            />
          ))}
        </>
      }
      actions={headerActions}
    />
  );

  const rail = (
    <EmploymentQuickFacts
      groups={display.quickFacts}
      valueClassNames={display.valueClassNames}
      person={
        <QuickFactPerson
          name={employeeDisplayName}
          subtitle={`#${contract.employee.employeeNumber}`}
          initials={personInitials(
            contract.employee.firstName,
            contract.employee.lastName,
          )}
          photoSrc={employeePhotoSrc}
          href={showPersonLink || access.isSelfService ? employeeHref : null}
        />
      }
    />
  );

  const renderWidget = (field: string, { sectionLabel }: { sectionLabel: string }) => {
    switch (field) {
      case "period_timeline":
        return contract.endDate ? (
          <SpanBar
            start={contract.startDate}
            end={contract.endDate}
            probationEnd={contract.probationEndDate}
            startLabel={`Starts ${formatDisplayDate(contract.startDate)}`}
            endLabel={`Ends ${formatDisplayDate(contract.endDate)}`}
          />
        ) : (
          // Open-ended: no expiry is drawn or invented; recorded milestones only.
          <EmploymentMilestoneList milestones={display.milestones} />
        );
      case "milestones":
        return <EmploymentMilestoneList milestones={display.milestones} />;
      case "leave_entitlement":
        return <ContractLeaveYearSummary rows={contract.leaveYears} title={sectionLabel} />;
      case "allowances":
        return (
          <ContractAllowanceList
            contract={contract}
            amendHref={
              access.canManage && contract.isCurrent
                ? `/people/employees/${id}/contracts/${contract.id}/amend`
                : null
            }
          />
        );
      case "gratuity":
        return (
          <ContractGratuityPanel
            settlement={gratuitySettlement}
            canManage={canManageGratuity}
            employeeId={id}
            contractId={contractId}
            fallback={{
              eligible: contract.gratuityEligible,
              rate: contract.gratuityRate,
              taxRate: contract.gratuityTaxRate,
              contractMonths: compensation.contractMonths,
              estimatedGrossEarnings: compensation.estimatedGrossEarnings,
              estimatedGrossGratuity: compensation.estimatedGrossGratuity,
              estimatedTax: compensation.estimatedTax,
              estimatedNetGratuity: compensation.estimatedNetGratuity,
              currency: contract.currency,
            }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <BreadcrumbLabelOverridesProvider
      labels={{
        [`/people/employees/${contract.employee.id}`]: `${contract.employee.firstName} ${contract.employee.lastName}`,
        [`/people/employees/${contract.employee.id}/contracts/${contract.id}`]:
          contract.contractNumber ?? "Contract",
      }}
    >
    <PageShell size="xl">
      <RecordShell band={band} rail={rail}>
      {contract.amendedAfterCollection ? (
        <div className="flex items-start gap-2 py-1 text-sm font-medium text-warning-ink" role="note">
          The employee already collected the previous version of this contract.
          This record is an amendment after that collection.
        </div>
      ) : null}

      {plannedEnd?.lastWorkingDay ? (
        <div className="flex items-start gap-2 py-1 text-sm font-medium text-warning-ink" role="note">
          Not continuing after probation. Last working day {formatDisplayDate(plannedEnd.lastWorkingDay)}; the contract
          closes after it.
        </div>
      ) : null}

      {canDecideProbation &&
      (probationStatus.phase === "ended" || probationStatus.phase === "upcoming") ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-1 text-sm font-medium text-warning-ink" role="note">
          <span>
            Probation {probationStatus.phase === "ended" ? "ended" : "ends"}{" "}
            {formatDisplayDate(contract.probationEndDate!)}. Confirm the appointment, extend it, or do not continue.
          </span>
          <Button nativeButton={false} size="sm" render={<Link href={decisionHref} />}>
            Record decision
          </Button>
        </div>
      ) : null}

      {access.canManage && display.record?.needsReview ? (
        <div className="flex items-start gap-2 py-1 text-sm font-medium text-warning-ink" role="note">
          Employment model needs review: {display.record.reviewReason ?? "confirm the model."}{" "}
          {canEditInPlace || contract.isCurrent ? (
            <Link
              href={`/people/employees/${id}/contracts/${contract.id}/${canEditInPlace ? "edit" : "amend"}`}
              className="font-medium underline underline-offset-4"
            >
              Confirm the model
            </Link>
          ) : null}
        </div>
      ) : null}

      {seatImpact ? (
        <CalmCard icon={Route} title={`This contract moves them to ${seatImpact.place}`}>
          <p className="text-sm text-muted-foreground">When it starts, their position changes with it. This is what that would do.</p>
          <ImpactList rows={seatImpact.rows} />
        </CalmCard>
      ) : null}

      {canDecideProbation && !isEmployeeSelf ? (
        <p className="py-1 text-sm text-muted-foreground">
          Probation to {formatDisplayDate(contract.probationEndDate!)}.{" "}
          <Link href={`/people/employees/${id}/contracts/${contract.id}/probation-plan`} className="font-medium text-foreground underline underline-offset-4">
            Reviews and objectives
          </Link>
        </p>
      ) : null}

      <EmploymentOverviewSections
        sections={display.sections}
        renderWidget={renderWidget}
        valueClassNames={display.valueClassNames}
      />

      {access.canManage ? (
        <ProbationDecisionsPanel
          decisions={probationDecisions}
          canUseRegistry={probationDecisions.length > 0 && (await canUseRegistryForAuthority())}
          today={todayIsoDate()}
        />
      ) : null}

      <WhoDidWhat className="mt-4" steps={await getContractPeople(contract.id)} />

      <EmploymentContractLifecyclePanel
        contractId={contract.id}
        employeeId={id}
        status={contract.status}
        employeeSignedAt={contract.employeeSignedAt}
        orgSignedAt={contract.orgSignedAt}
        documentFileName={contract.documentFileName}
        canManage={access.canManage}
        isEmployeeSelf={isEmployeeSelf}
        employeeName={employeeDisplayName}
        signerName={currentUser ? `${currentUser.firstName} ${currentUser.lastName}` : ""}
      />

      <ContractStoredFileVersionHistory
        employeeId={id}
        contractId={contract.id}
        versions={documentVersions}
        canManage={access.canManage}
      />

      {dutyForm ? <DutyCard form={dutyForm} canOpen={access.canManage || isEmployeeSelf} /> : mayStartDuty ? <StartDutyButton subject={{ contractId: contract.id }} label="Start an assumption of duty" /> : null}

      <ContractVersionHistoryTabs
        employeeId={id}
        previousVersions={
          viewerAccess.remuneration
            ? contract.previousVersions
            : contract.previousVersions.map((version) => ({ ...version, baseSalary: "" }))
        }
        showPay={viewerAccess.remuneration}
      />
      </RecordShell>
    </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}

function ContractAllowanceList({
  contract,
  amendHref,
}: {
  contract: NonNullable<Awaited<ReturnType<typeof getEmploymentContractProfile>>>;
  amendHref: string | null;
}) {
  if (contract.allowances.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No allowances are recorded for this contract.
      </p>
    );
  }
  return (
    <>
      {amendHref ? (
        <p className="mb-4 text-xs text-muted-foreground">
          To change amounts or taxability, use{" "}
          <Link
            href={amendHref}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Amend
          </Link>
          .
        </p>
      ) : null}

      <div className="divide-y divide-border">
        {contract.allowances.map((allowance) => (
          <div
            key={allowance.id}
            className="grid grid-cols-2 gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[1fr_10rem_10rem_8rem]"
          >
            <div className="col-span-2 md:col-span-1">
              <p className="text-sm font-medium text-heading">
                {allowance.categoryName}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {allowance.notes || "No additional notes"}
              </p>
            </div>

            <div>
              <p className="text-xs text-muted-foreground">Amount</p>
              <p className="mt-1 text-sm font-medium">
                {formatMoney(allowance.amount, {
                  currency: contract.currency,
                })}
              </p>
            </div>

            <div>
              <p className="text-xs text-muted-foreground">Frequency</p>
              <p className="mt-1 text-sm font-medium">
                {label(allowance.frequency)}
              </p>
            </div>

            <div>
              <p className="text-xs text-muted-foreground">Taxable</p>
              <p className="mt-1 text-sm font-medium">
                {allowance.isTaxable ? "Yes" : "No"}
              </p>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Monthly gross in Quick facts = base salary + recurring allowances.
      </p>
    </>
  );
}
