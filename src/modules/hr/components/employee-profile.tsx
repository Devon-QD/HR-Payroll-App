import type { ReactNode } from "react";
import Link from "next/link";
import {
  BriefcaseBusiness,
  CalendarDays,
  FileSignature,
  FileText,
  HeartHandshake,
  House,
  IdCard,
  Pencil,
  Plus,
  ShieldCheck,
  UserPlus,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  Field,
  FieldGrid,
  SectionCard,
} from "@/src/components/record/record-shell";
import { ageFromDateOfBirth } from "@/src/lib/age";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate } from "@/src/lib/format";
import type { EmployeeProfileRecord } from "@/src/modules/hr/data/get-employee-form-data";
import type {
  SelfServiceLeaveBalanceSummary,
  SelfServiceSupervisorSummary,
  SelfServiceVacationForfeitureWarning,
} from "@/src/modules/hr/data/get-self-service-profile-extras";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import { EmployeeEntityNav } from "./employee-entity-nav";
import { PeoplePageHeader } from "./people-page-header";
import {
  EmployeeFileCompletenessBar,
  EmployeeFileCompletenessWarning,
} from "./employee-file-completeness";
import {
  employeeHeaderBadgeLabel,
  resolveEmployeeLeadershipRole,
} from "@/src/modules/hr/lib/employee-leadership-role";
import {
  isFullEmployee,
  requiresEmployeeFile,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";

type FileCompletenessSummary = {
  completeCount: number;
  totalCount: number;
  percentComplete: number;
  isComplete: boolean;
  missingLabels?: string[];
};

type EmployeeProfileProps = {
  employee: EmployeeProfileRecord;
  /** HR manage actions (edit, assignments, contracts admin). */
  canManage?: boolean;
  /** Link to Administration → Access for the linked user account. */
  canManageAccess?: boolean;
  /** Employees module sub-nav (directory, structure, leave config). */
  showPeopleNav?: boolean;
  /** Viewing the signed-in user's record. */
  isOwnProfile?: boolean;
  /** Read-only self-service view at `/me` (not the HR employee record). */
  isSelfService?: boolean;
  /** Show leave CTAs when the user can request leave. */
  canRequestLeave?: boolean;
  mostRecentPayslipHref?: string;
  mostRecentPayslipPeriodLabel?: string;
  mostRecentPayslipIsPosted?: boolean;
  payslipHistoryHref?: string;
  payslipHistoryCount?: number;
  supervisor?: SelfServiceSupervisorSummary | null;
  leaveBalances?: SelfServiceLeaveBalanceSummary[];
  vacationForfeitureWarning?: SelfServiceVacationForfeitureWarning | null;
  /** HR: employee file checklist completeness summary. */
  fileCompleteness?: FileCompletenessSummary | null;
  /** When true, skip PageShell + header (used under `/me` layout / HR chrome). */
  embedded?: boolean;
  /**
   * HR Overview: only Personal + Identity under `#record`.
   * Employment pulse / attention / timeline live on the page shell.
   */
  recordOnly?: boolean;
};

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function displayValue(value: string | null | undefined): string {
  return value?.trim() || "Not provided";
}

function displayDateOfBirth(value: string | null | undefined): string {
  const displayedValue = formatDisplayDate(value, {
    fallback: displayValue(value),
  });
  const age = ageFromDateOfBirth(value);

  return age === null ? displayedValue : `${displayedValue} (${age})`;
}

function Detail({
  labelText,
  value,
}: {
  labelText: string;
  value: ReactNode;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{labelText}</p>
      <div className="mt-1.5 whitespace-pre-wrap text-sm font-medium">
        {value}
      </div>
    </div>
  );
}

function formatSupervisorValue(
  supervisor: SelfServiceSupervisorSummary | null | undefined,
): string {
  if (!supervisor) {
    return "Not available";
  }

  if (supervisor.employeeName) {
    const acting = supervisor.isActing ? " (acting)" : "";
    const position = supervisor.positionTitle
      ? ` · ${supervisor.positionTitle}`
      : "";
    return `${supervisor.employeeName}${acting}${position}`;
  }

  if (supervisor.positionTitle) {
    return `${supervisor.positionTitle} (vacant)`;
  }

  return "Not assigned";
}

function formatLeaveQuantity(value: string): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function CurrentContractSection({
  contract,
  heading,
  contractsHref,
  showContractsButton,
  contractsButtonLabel,
}: {
  contract: NonNullable<EmployeeProfileRecord["currentContract"]> | null;
  heading: string;
  contractsHref: string;
  showContractsButton: boolean;
  contractsButtonLabel: string;
}) {
  const probation = resolveProbationStatus(contract?.probationEndDate ?? null);

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="size-4 text-muted-foreground" />
          <SectionHeading>{heading}</SectionHeading>
        </div>

        {showContractsButton ? (
          <Button
            nativeButton={false}
            size="sm"
            variant="outline"
            render={<Link href={contractsHref} />}
          >
            <FileSignature />
            {contractsButtonLabel}
          </Button>
        ) : null}
      </div>

      {!contract ? (
        <p className="text-sm text-muted-foreground">
          No current employment contract is recorded.
        </p>
      ) : (
        <div className="space-y-5">
          {(probation.phase === "active" ||
            probation.phase === "upcoming" ||
            probation.phase === "ended") &&
          probation.label ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  probation.phase === "ended" ? "outline" : "warning"
                }
              >
                {probation.label}
              </Badge>
              {contract.probationEndDate ? (
                <span className="text-xs text-muted-foreground">
                  Probation ends{" "}
                  {formatDisplayDate(contract.probationEndDate)}
                </span>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-6 md:grid-cols-2">
            <Detail labelText="Position" value={contract.positionTitle} />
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
            <Detail
              labelText="Probation end"
              value={
                contract.probationEndDate
                  ? formatDisplayDate(contract.probationEndDate)
                  : "No probation period"
              }
            />
            <Detail
              labelText="Base salary"
              value={
                <MoneyAmount
                  value={contract.baseSalary}
                  currency={contract.currency}
                  size="card"
                />
              }
            />
            {contract.allowances.length === 0 ? (
              <Detail labelText="Allowances" value="None" />
            ) : (
              contract.allowances.map((allowance) => (
                <Detail
                  key={allowance.id}
                  labelText={`${allowance.categoryName} (${label(allowance.frequency)}${
                    allowance.isTaxable ? ", taxable" : ""
                  })`}
                  value={
                    <MoneyAmount
                      value={allowance.amount}
                      currency={contract.currency}
                      size="card"
                    />
                  }
                />
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function idTypeLabel(value: EmployeeProfileRecord["idType"]): string | null {
  switch (value) {
    case "NATIONAL_ID":
      return "National ID";
    case "DRIVERS_PERMIT":
      return "Driver's Permit";
    case "NON_NATIONAL":
      return "Non-national ID (passport / foreign ID)";
    default:
      return null;
  }
}

/**
 * Record page v2 read view: section cards with icon tiles and a 4-column
 * field grid (2 on phones). Same fields and the same visibility as before.
 */
function PersonalAndIdentitySections({
  employee,
}: {
  employee: EmployeeProfileRecord;
}) {
  const dateOfBirth = employee.dateOfBirth
    ? displayDateOfBirth(employee.dateOfBirth)
    : null;

  return (
    <>
      <SectionCard icon={IdCard} title="Basic information">
        {/* Grouped rows so related fields stay together: the name is never
            split across two rows by the 4-column flow. */}
        <div className="flex flex-col gap-3.5">
          <FieldGrid>
            <Field label="Employee #" value={employee.employeeNumber} />
            <Field label="Status" value={label(employee.employmentStatus)} />
            <Field label="Date of birth" value={dateOfBirth} />
            <Field label="Phone" value={employee.phone} />
          </FieldGrid>
          <FieldGrid>
            <Field label="First name" value={employee.firstName} />
            <Field label="Middle name" value={employee.middleName} empty="—" />
            <Field label="Last name" value={employee.lastName} />
            <Field label="Preferred name" value={employee.preferredName} />
          </FieldGrid>
          <FieldGrid>
            <Field label="Work email" value={employee.workEmail} span={2} />
            <Field label="Personal email" value={employee.personalEmail} span={2} />
          </FieldGrid>
        </div>
      </SectionCard>

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <SectionCard icon={House} title="Address">
          <FieldGrid columns={2}>
            <Field label="Address" value={employee.address} span="full" />
          </FieldGrid>
        </SectionCard>

        <SectionCard icon={HeartHandshake} title="Emergency contact">
          <FieldGrid columns={2}>
            <Field
              label="Name"
              value={employee.emergencyContactName}
              span="full"
            />
            <Field
              label="Relationship"
              value={employee.emergencyContactRelationship}
            />
            <Field label="Phone" value={employee.emergencyContactPhone} />
          </FieldGrid>
        </SectionCard>
      </div>

      <SectionCard icon={ShieldCheck} title="Identity & statutory">
        <FieldGrid>
          <Field label="NIS number" value={employee.nisNumber} />
          <Field label="BIR number" value={employee.birNumber} />
          <Field label="ID type" value={idTypeLabel(employee.idType)} empty="—" />
          <Field label="ID number" value={employee.idNumber} />
        </FieldGrid>
      </SectionCard>
    </>
  );
}

export function EmployeeProfile({
  employee,
  canManage = false,
  canManageAccess = false,
  showPeopleNav = false,
  isOwnProfile = false,
  isSelfService = false,
  canRequestLeave = false,
  mostRecentPayslipHref,
  mostRecentPayslipPeriodLabel,
  mostRecentPayslipIsPosted = false,
  payslipHistoryHref,
  supervisor = null,
  leaveBalances = [],
  vacationForfeitureWarning = null,
  fileCompleteness = null,
  embedded = false,
  recordOnly = false,
}: EmployeeProfileProps) {
  const displayName = `${employee.firstName}${
    employee.middleName ? ` ${employee.middleName}` : ""
  } ${employee.lastName}`;
  const fullEmployee = isFullEmployee(employee.workforceCategory);
  const boardMember = employee.workforceCategory === "BOARD";
  const showEmployeeFile = requiresEmployeeFile(employee.workforceCategory);
  const categoryBadge = workforceCategoryBadgeLabel(employee.workforceCategory);
  const leadershipRole = resolveEmployeeLeadershipRole({
    positionTitle: employee.position?.title ?? null,
    reportsToPositionId: employee.position?.reportsToPositionId ?? null,
    directReportCount: employee.position?.directReportCount ?? 0,
  });
  const leadershipBadge = (
    <Badge variant="outline">
      {employeeHeaderBadgeLabel(
        leadershipRole,
        employee.position?.title ?? employee.currentContract?.positionTitle,
      )}
    </Badge>
  );
  const skipChrome = embedded || isSelfService;
  const contractsHref = isSelfService
    ? "/me/contracts"
    : `/people/employees/${employee.id}/contracts`;
  const documentsHref = isSelfService
    ? "/me/documents"
    : `/people/employees/${employee.id}/documents`;
  /** Entity tabs already cover these destinations — avoid duplicate body CTAs. */
  const showSectionNavButtons = !isSelfService && !showPeopleNav;

  const headerTitle = displayName;
  const headerDescription = boardMember
    ? "Board payee record"
    : isOwnProfile
      ? `Your record · ${employee.employeeNumber}`
      : `Workforce record · ${employee.employeeNumber}`;
  const headerBadge = boardMember ? (
    <Badge variant="secondary">Board member</Badge>
  ) : (
    leadershipBadge
  );
  const headerActions = canManage ? (
    <PageActionsEnd>
      <Button
        nativeButton={false}
        render={<Link href={`/people/employees/${employee.id}/edit`} />}
      >
        <Pencil />
        Edit
      </Button>
      {canManageAccess && employee.userId ? (
        <OverflowMenu
          label="Employee actions"
          items={[
            {
              key: "manage-access",
              label: "Manage access",
              href: `/administration/access/users/${employee.userId}#assign-role`,
            },
          ]}
        />
      ) : null}
    </PageActionsEnd>
  ) : undefined;

  if (recordOnly) {
    const recordBody = (
      <div id="record" className="flex scroll-mt-24 flex-col gap-5">
        <PersonalAndIdentitySections employee={employee} />
      </div>
    );

    if (skipChrome) {
      return recordBody;
    }

    return (
      <PageShell size={showPeopleNav ? "lg" : "md"}>{recordBody}</PageShell>
    );
  }

  const body = (
    <>
      {!skipChrome && showPeopleNav ? (
        <PeoplePageHeader
          code={employee.employeeNumber}
          title={headerTitle}
          section="Overview"
          description={headerDescription}
          actions={headerActions}
          badge={headerBadge}
          status={
            !isSelfService ? (
              <div className="flex flex-wrap items-center gap-2">
                {categoryBadge ? (
                  <Badge variant="secondary">{categoryBadge}</Badge>
                ) : null}
                <Badge variant="outline">
                  {label(employee.employmentStatus)}
                </Badge>
                <Badge variant="outline">{label(employee.employmentType)}</Badge>
              </div>
            ) : undefined
          }
        />
      ) : null}
      {!skipChrome && !showPeopleNav ? (
        <PageHeader
          code={employee.employeeNumber}
          title={headerTitle}
          section="Overview"
          description={headerDescription}
          actions={headerActions}
          badge={headerBadge}
          status={
            !isSelfService ? (
              <div className="flex flex-wrap items-center gap-2">
                {categoryBadge ? (
                  <Badge variant="secondary">{categoryBadge}</Badge>
                ) : null}
                <Badge variant="outline">
                  {label(employee.employmentStatus)}
                </Badge>
                <Badge variant="outline">{label(employee.employmentType)}</Badge>
              </div>
            ) : undefined
          }
        />
      ) : null}

      {!skipChrome && !isSelfService && showPeopleNav ? (
        <EmployeeEntityNav
          employeeId={employee.id}
          current="profile"
          workforceCategory={employee.workforceCategory}
          isFullEmployee={fullEmployee}
        />
      ) : null}

      {canManage &&
      showEmployeeFile &&
      fileCompleteness &&
      !fileCompleteness.isComplete ? (
        <EmployeeFileCompletenessWarning
          completeCount={fileCompleteness.completeCount}
          totalCount={fileCompleteness.totalCount}
          missingLabels={fileCompleteness.missingLabels}
          documentsHref={documentsHref}
        />
      ) : null}
      {canManage && showEmployeeFile && fileCompleteness ? (
        <EmployeeFileCompletenessBar
          completeCount={fileCompleteness.completeCount}
          totalCount={fileCompleteness.totalCount}
          percentComplete={fileCompleteness.percentComplete}
          className="max-w-md"
        />
      ) : null}

      <PersonalAndIdentitySections employee={employee} />

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="size-4 text-muted-foreground" />
            <SectionHeading>
              {fullEmployee ? "Employment information" : "Engagement"}
            </SectionHeading>
          </div>

          {canManage && fullEmployee && showSectionNavButtons ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                nativeButton={false}
                size="sm"
                variant="outline"
                render={
                  <Link
                    href={`/people/employees/${employee.id}/job-description`}
                  />
                }
              >
                <FileText />
                Job description
              </Button>
              <Button
                nativeButton={false}
                size="sm"
                render={
                  <Link
                    href={`/people/employees/${employee.id}/assignments/new`}
                  />
                }
              >
                <UserPlus />
                {employee.position ? "Change position" : "Assign to position"}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {fullEmployee ? (
            <>
              <Detail
                labelText="Department"
                value={
                  employee.department
                    ? `${employee.department.name}${employee.department.code ? ` (${employee.department.code})` : ""}`
                    : "Unassigned"
                }
              />

              <Detail
                labelText="Position"
                value={
                  employee.position
                    ? `${employee.position.title}${employee.position.code ? ` (${employee.position.code})` : ""}`
                    : "Unassigned"
                }
              />

              <Detail
                labelText="Reports to"
                value={formatSupervisorValue(supervisor)}
              />

              <Detail
                labelText="Leave workflow"
                value={
                  employee.leaveWorkflowProfileName
                    ? employee.leaveWorkflowProfileName
                    : employee.positionDefaultLeaveWorkflowProfileName
                      ? `Position default · ${employee.positionDefaultLeaveWorkflowProfileName}`
                      : "Organization default"
                }
              />
            </>
          ) : null}

          {categoryBadge ? (
            <Detail labelText="Workforce category" value={categoryBadge} />
          ) : null}

          <Detail
            labelText="Employment type"
            value={label(employee.employmentType)}
          />

          <Detail
            labelText="Status"
            value={label(employee.employmentStatus)}
          />

          <Detail
            labelText={fullEmployee ? "Hire date" : "Engagement start"}
            value={formatDisplayDate(employee.hireDate, {
              fallback: "Not provided",
            })}
          />

          <Detail
            labelText="Termination date"
            value={employee.terminationDate ?? "Not applicable"}
          />
        </div>

        {isSelfService &&
        fullEmployee &&
        supervisor?.issueMessage &&
        !supervisor.employeeName ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {supervisor.issueMessage}
          </p>
        ) : null}
      </section>

      <CurrentContractSection
        contract={employee.currentContract}
        heading={isSelfService ? "My current contract" : "Current contract"}
        contractsHref={contractsHref}
        showContractsButton={isSelfService || showSectionNavButtons}
        contractsButtonLabel={
          isSelfService ? "View all contracts" : "Contracts"
        }
      />

      {isSelfService && fullEmployee ? (
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="size-4 text-muted-foreground" />
              <SectionHeading>Leave on current contract</SectionHeading>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                nativeButton={false}
                size="sm"
                variant="outline"
                render={<Link href="/me/leave" />}
              >
                View leave
              </Button>
              {canRequestLeave ? (
                <Button
                  nativeButton={false}
                  size="sm"
                  render={<Link href="/me/leave/new" />}
                >
                  <Plus />
                  Request leave
                </Button>
              ) : null}
            </div>
          </div>

          {vacationForfeitureWarning ? (
            <PageAlert
              severity={
                vacationForfeitureWarning.isUrgent ? "critical" : "warning"
              }
              title="Mandatory vacation cannot roll over"
              className="mb-4"
            >
              <p>{vacationForfeitureWarning.message}</p>
            </PageAlert>
          ) : null}

          {leaveBalances.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No leave balances are on your current employment contract yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Leave type</th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Year entitlement
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Available this year
                    </th>
                    <th className="px-3 py-2.5 font-medium">Cycle ends</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {leaveBalances.map((balance) => (
                    <tr key={`${balance.leaveTypeCode}-${balance.cycleEnd}`}>
                      <td className="px-3 py-2.5">
                        <span className="font-medium">
                          {balance.leaveTypeName}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {balance.leaveTypeCode}
                        </span>
                        {balance.rolledOverFromPriorYears ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            +{formatLeaveQuantity(balance.rolledOverFromPriorYears)}{" "}
                            rolled over
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatLeaveQuantity(balance.entitlement)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                        {formatLeaveQuantity(balance.availableBalance)}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        {formatDisplayDate(balance.cycleEnd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {isSelfService && mostRecentPayslipHref ? (
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Wallet className="size-4 text-muted-foreground" />
              <SectionHeading>Payslip</SectionHeading>
            </div>
            {payslipHistoryHref ? (
              <Button
                nativeButton={false}
                size="sm"
                variant="outline"
                render={<Link href={payslipHistoryHref} />}
              >
                Payslip history
              </Button>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Most recent:{" "}
            <Link
              href={mostRecentPayslipHref}
              className="font-medium text-foreground underline-offset-2 hover:underline"
            >
              {mostRecentPayslipPeriodLabel ?? "Open payslip"}
            </Link>
            {mostRecentPayslipIsPosted ? null : (
              <span className="text-muted-foreground"> · live preview</span>
            )}
          </p>
        </section>
      ) : null}

      {!isSelfService ? (
        <footer className="border-t border-border pt-5">
          <p className="text-xs text-muted-foreground">
            {employee.contractCount} contract record
            {employee.contractCount === 1 ? "" : "s"}
          </p>
        </footer>
      ) : null}
    </>
  );

  if (skipChrome) {
    return body;
  }

  return (
    <PageShell size={showPeopleNav ? "lg" : "md"}>{body}</PageShell>
  );
}
