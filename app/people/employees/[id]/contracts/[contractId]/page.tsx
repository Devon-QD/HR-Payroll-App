import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  Banknote,
  CalendarClock,
  CalendarDays,
  Coins,
  FileSignature,
  Gift,
  Hourglass,
  PackageCheck,
  PenLine,
  ScrollText,
} from "lucide-react";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import {
  RailGroup,
  RailLine,
  RailPerson,
  RailStat,
  RecordShell,
  RecordSummaryRail,
  SectionCard,
} from "@/src/components/record/record-shell";
import { personInitials } from "@/src/lib/person-initials";
import {
  canViewProfilePhoto,
  getProfilePhotoSrc,
} from "@/src/modules/hr/data/profile-photo";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { cn } from "@/lib/utils";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { ContractVersionHistoryTabs } from "@/src/modules/hr/components/contract-version-history-tabs";
import { EmploymentContractDetailActions } from "@/src/modules/hr/components/employment-contract-detail-actions";
import { EmploymentContractLifecyclePanel } from "@/src/modules/hr/components/employment-contract-lifecycle-panel";
import { JobDescriptionAttachForm } from "@/src/modules/hr/components/job-description-attach-form";
import { ContractGratuityPanel } from "@/src/modules/hr/components/contract-gratuity-panel";
import { ContractLeaveYearSummary } from "@/src/modules/hr/components/contract-leave-year-summary";
import { ContractStoredFileVersionHistory } from "@/src/modules/hr/components/stored-file-version-history";
import {
  calculateContractCompensation,
  getEmploymentContractProfile,
} from "@/src/modules/hr/data/get-employment-contracts";
import { getStoredFileVersionChain } from "@/src/modules/hr/lib/stored-file-version-chain";
import { getAttachableJobDescriptions } from "@/src/modules/hr/data/get-job-descriptions";
import { formatJobDescriptionOptionLabel } from "@/src/modules/hr/lib/attached-job-description";
import { canEditEmploymentContractInPlace } from "@/src/modules/hr/lib/can-edit-employment-contract-in-place";
import {
  formatProbationCountdown,
  PROBATION_WARNING_DAYS,
  resolveProbationStatus,
} from "@/src/modules/hr/lib/contract-probation";
import { getGratuitySettlementForContract } from "@/src/modules/payroll/data/get-gratuity-settlements";
import { resolveEmployeeContractAccess } from "@/src/modules/hr/data/require-people-access";
import { daysUntilExpiry } from "@/src/modules/hr/lib/correspondence-visibility";
import { isEmploymentContractCleanupEligible } from "@/src/modules/hr/lib/expired-contract-cleanup";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export const metadata: Metadata = {
  title: "Employment Contract",
};

export const dynamic = "force-dynamic";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function Detail({
  labelText,
  value,
  valueClassName,
}: {
  labelText: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="nx-field">
      <p className="nx-field-label">{labelText}</p>
      <p className={cn("nx-field-value", valueClassName)}>{value}</p>
    </div>
  );
}

const CONTRACT_EXPIRY_WARNING_DAYS = 90;
const CONTRACT_EXPIRY_CRITICAL_DAYS = 30;
const CONTINUATION_CHANGE_TYPES = new Set(["RENEWAL", "EXTENSION"]);

function formatDaysRemainingBeforeEnd(days: number): string {
  if (days < 0) {
    const elapsed = Math.abs(days);
    return elapsed === 1
      ? "Expired 1 day ago"
      : `Expired ${elapsed} days ago`;
  }

  if (days === 0) {
    return "Ends today";
  }

  return days === 1 ? "1 day remaining" : `${days} days remaining`;
}

function contractExpiryCountdownClass(days: number): string {
  if (days <= CONTRACT_EXPIRY_CRITICAL_DAYS) {
    return "text-destructive";
  }

  return "text-warning-foreground";
}

function formatCollectedDisplay(value: string | null): string {
  if (!value) {
    return "Not collected";
  }

  return value.slice(0, 10);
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

  const jobDescriptions = await getAttachableJobDescriptions(
    contract.jobDescriptionId ? [contract.jobDescriptionId] : [],
  );
  const attachedJobDescription = jobDescriptions.find(
    (option) => option.id === contract.jobDescriptionId,
  );
  const attachedJobDescriptionLabel = attachedJobDescription
    ? formatJobDescriptionOptionLabel(attachedJobDescription)
    : "No job description attached";

  const compensation = await calculateContractCompensation(contract);
  const gratuitySettlement = contract.gratuityEligible
    ? await getGratuitySettlementForContract(contractId)
    : null;
  const canManageGratuity = access.capabilities.can("payroll.manage");
  const isCollected = Boolean(contract.collectedAt);
  const isEmployeeSelf = currentUser?.employeeId === id;
  const daysRemaining = contract.endDate
    ? daysUntilExpiry(new Date(`${contract.endDate}T00:00:00.000Z`))
    : null;
  const probationStatus = resolveProbationStatus(contract.probationEndDate);
  const showProbationCountdown =
    contract.isCurrent &&
    probationStatus.daysUntilEnd !== null &&
    probationStatus.daysUntilEnd <= PROBATION_WARNING_DAYS;
  const hasContinuationContract = contract.amendments.some(
    (successor) =>
      CONTINUATION_CHANGE_TYPES.has(successor.changeType) &&
      successor.status !== "CANCELLED",
  );
  const showExpiryCountdown =
    !hasContinuationContract &&
    daysRemaining !== null &&
    daysRemaining <= CONTRACT_EXPIRY_WARNING_DAYS &&
    (daysRemaining >= 0 || contract.isCurrent);
  const closeHref = `/people/employees/${id}/contracts/${contract.id}/close`;

  const employeeDisplayName = `${contract.employee.firstName} ${contract.employee.lastName}`;
  const employeePhotoSrc = canViewProfilePhoto(access.capabilities, id)
    ? await getProfilePhotoSrc(id)
    : null;
  const headerDescription = access.isSelfService
    ? `${employeeDisplayName} · your employment contract`
    : `${employeeDisplayName} · ${contract.employee.employeeNumber}`;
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
  const probationTone = probationStatus.phase === "ended" ? "neutral" : "warning";
  const band = (
    <RecordBand
      title={contract.jobTitle}
      eyebrow={contract.contractNumber ?? "Contract"}
      subtitle={headerDescription}
      icon={<FileSignature />}
      chips={
        <>
          <RecordBandChip
            label={contract.isCurrent ? "Current" : label(contract.status)}
            tone={contract.isCurrent ? "success" : "neutral"}
          />
          <RecordBandChip label={label(contract.contractType)} />
          <RecordBandChip label={isCollected ? "Collected" : "Not collected"} />
          {contract.amendedAfterCollection ? (
            <RecordBandChip label="Amended after collection" tone="danger" />
          ) : null}
          {probationStatus.label ? (
            <RecordBandChip label={probationStatus.label} tone={probationTone} />
          ) : null}
        </>
      }
      actions={headerActions}
    />
  );

  const rail = (
    <RecordSummaryRail>
      <RailGroup title="Employee">
        <RailPerson
          name={employeeDisplayName}
          subtitle={contract.employee.employeeNumber}
          initials={personInitials(
            contract.employee.firstName,
            contract.employee.lastName,
          )}
          photoSrc={employeePhotoSrc}
          href={showPersonLink || access.isSelfService ? employeeHref : null}
        />
      </RailGroup>
      <RailGroup title="Dates">
        <RailLine icon={CalendarDays} note="Start">
          {formatDisplayDate(contract.startDate)}
        </RailLine>
        <RailLine
          icon={CalendarClock}
          note={
            showExpiryCountdown && daysRemaining !== null
              ? formatDaysRemainingBeforeEnd(daysRemaining)
              : "End"
          }
        >
          {contract.endDate ? formatDisplayDate(contract.endDate) : "No end date"}
        </RailLine>
        <RailLine icon={Hourglass} note="Probation end">
          {contract.probationEndDate
            ? formatDisplayDate(contract.probationEndDate)
            : "No probation"}
        </RailLine>
      </RailGroup>
      <RailGroup title="Pay">
        <RailStat
          label="Base salary"
          value={formatMoney(contract.baseSalary, { currency: contract.currency })}
        />
        <RailStat
          label="Monthly gross"
          value={formatMoney(compensation.monthlyGrossCompensation, {
            currency: contract.currency,
          })}
        />
        <RailStat
          label="Annual gross"
          value={formatMoney(compensation.annualGrossCompensation, {
            currency: contract.currency,
          })}
        />
      </RailGroup>
      <RailGroup title="Paperwork">
        <RailLine icon={PenLine} note="Signed">
          {contract.signedDate ?? "Not recorded"}
        </RailLine>
        <RailLine icon={PackageCheck} note="Collected">
          {formatCollectedDisplay(contract.collectedAt)}
        </RailLine>
      </RailGroup>
    </RecordSummaryRail>
  );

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
        <div className="border-y border-warning/40 bg-warning/10 py-3 text-sm text-warning-foreground">
          The employee already collected the previous version of this contract.
          This record is an amendment after that collection.
        </div>
      ) : null}

      {access.canManage &&
      contract.isCurrent &&
      probationStatus.phase === "ended" ? (
        <div className="border-y border-warning/40 bg-warning/10 py-3 text-sm text-warning-foreground">
          Probation ended
          {contract.probationEndDate
            ? ` on ${formatDisplayDate(contract.probationEndDate)}`
            : ""}
          . Employment continues on this contract unless you close it.{" "}
          <Link
            href={closeHref}
            className="font-medium underline underline-offset-4"
          >
            Close contract
          </Link>{" "}
          if service should not continue.
        </div>
      ) : null}

      {access.canManage &&
      contract.isCurrent &&
      probationStatus.phase === "upcoming" ? (
        <div className="border-y border-warning/40 bg-warning/10 py-3 text-sm text-warning-foreground">
          {probationStatus.label}
          {contract.probationEndDate
            ? ` (${formatDisplayDate(contract.probationEndDate)})`
            : ""}
          . If the employee should not continue after probation,{" "}
          <Link
            href={closeHref}
            className="font-medium underline underline-offset-4"
          >
            close the contract
          </Link>
          .
        </div>
      ) : null}

      <EmploymentContractLifecyclePanel
        contractId={contract.id}
        employeeId={id}
        status={contract.status}
        employeeSignedAt={contract.employeeSignedAt}
        orgSignedAt={contract.orgSignedAt}
        documentFileName={contract.documentFileName}
        canManage={access.canManage}
        isEmployeeSelf={isEmployeeSelf}
      />

      <ContractStoredFileVersionHistory
        employeeId={id}
        contractId={contract.id}
        versions={documentVersions}
        canManage={access.canManage}
      />

      <ContractVersionHistoryTabs
        employeeId={id}
        previousVersions={contract.previousVersions}
      />

      <SectionCard icon={ScrollText} title="Contract information" headingLevel={2}>
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
          <Detail
            labelText="Contract action"
            value={label(contract.changeType)}
          />
          <Detail labelText="Position" value={contract.jobTitle} />
          <Detail
            labelText="Job description"
            value={attachedJobDescriptionLabel}
          />
          {access.canManage ? (
            // Facts read first; editing sits in a clearly labelled box.
            <details className="rounded-xl border bg-muted/20 px-4 py-3 md:col-span-2">
              <summary className="cursor-pointer text-sm font-medium">
                Change job description
              </summary>
              <div className="mt-3">
                <JobDescriptionAttachForm
                  employeeId={id}
                  contractId={contract.id}
                  currentJobDescriptionId={contract.jobDescriptionId}
                  positionId={contract.positionId}
                  currentJobTitle={contract.jobTitle}
                  options={jobDescriptions}
                />
              </div>
            </details>
          ) : null}
          <Detail
            labelText="Start date"
            value={formatDisplayDate(contract.startDate)}
          />
          <Detail
            labelText="End date"
            value={
              contract.endDate
                ? formatDisplayDate(contract.endDate)
                : "No end date"
            }
          />
          {showExpiryCountdown && daysRemaining !== null ? (
            <Detail
              labelText="Time remaining"
              value={formatDaysRemainingBeforeEnd(daysRemaining)}
              valueClassName={contractExpiryCountdownClass(daysRemaining)}
            />
          ) : null}
          <Detail
            labelText="Probation end"
            value={
              contract.probationEndDate
                ? formatDisplayDate(contract.probationEndDate)
                : "No probation"
            }
          />
          {showProbationCountdown && probationStatus.daysUntilEnd !== null ? (
            <Detail
              labelText="Probation remaining"
              value={formatProbationCountdown(probationStatus.daysUntilEnd)}
              valueClassName={
                probationStatus.daysUntilEnd <= 7
                  ? "text-destructive"
                  : "text-warning-foreground"
              }
            />
          ) : null}
          <Detail
            labelText="Signed date"
            value={contract.signedDate ?? "Not recorded"}
          />
          <Detail
            labelText="Collected"
            value={formatCollectedDisplay(contract.collectedAt)}
          />
          <Detail
            labelText="Base salary"
            value={formatMoney(contract.baseSalary, {
              currency: contract.currency,
            })}
          />
          <Detail
            labelText="Document reference"
            value={contract.documentReference ?? "Not recorded"}
          />
          <Detail
            labelText="Notes"
            value={contract.notes ?? "No notes recorded"}
          />
        </div>
      </SectionCard>

      {contract.leaveYears.length > 0 ? (
        <ContractLeaveYearSummary
          rows={contract.leaveYears}
          title="Leave entitlement by year"
        />
      ) : null}

      <SectionCard icon={Banknote} title="Compensation summary" headingLevel={2}>
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
          <Detail
            labelText="Monthly gross compensation"
            value={formatMoney(compensation.monthlyGrossCompensation, {
              currency: contract.currency,
            })}
          />

          <Detail
            labelText="Monthly recurring allowances"
            value={formatMoney(compensation.monthlyRecurringAllowances, {
              currency: contract.currency,
            })}
          />

          <Detail
            labelText="Annual gross compensation"
            value={formatMoney(compensation.annualGrossCompensation, {
              currency: contract.currency,
            })}
          />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Gross = base salary (above) + recurring allowances. Line items are in
          Allowances; gratuity is in Gratuity.
        </p>
      </SectionCard>

      <SectionCard icon={Coins} title="Allowances" headingLevel={2}>

        {contract.allowances.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No allowances are recorded for this contract.
          </p>
        ) : (
          <>
            {access.canManage && contract.isCurrent ? (
              <p className="mb-4 text-xs text-muted-foreground">
                To change amounts or taxability, use{" "}
                <Link
                  href={`/people/employees/${id}/contracts/${contract.id}/amend`}
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  Amend
                </Link>
                .
              </p>
            ) : null}

            <div className="divide-y divide-border/70">
              {contract.allowances.map((allowance) => (
                <div
                  key={allowance.id}
                  className="grid gap-4 py-5 md:grid-cols-[1fr_10rem_10rem_8rem]"
                >
                  <div>
                    <p className="text-sm font-medium">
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
          </>
        )}
      </SectionCard>

      <SectionCard icon={Gift} title="Gratuity" headingLevel={2}>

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
      </SectionCard>
      </RecordShell>
    </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
