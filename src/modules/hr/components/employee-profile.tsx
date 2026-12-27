import Link from "next/link";
import {
  BriefcaseBusiness,
  HeartHandshake,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  CalmCard,
  DetailItem,
  DetailList,
  EmptyLine,
  MissingDetails,
  RecordFootnote,
  SpanBar,
} from "@/src/components/record/detail";
import { ageFromDateOfBirth } from "@/src/lib/age";
import { formatDisplayDate } from "@/src/lib/format";
import { EmployeeAssignmentCorrection } from "@/src/modules/hr/components/employee-assignment-correction";
import type { AssignmentCorrection } from "@/src/modules/hr/data/get-assignment-correction";
import { EmployeeLeaveWorkflowPulseField } from "@/src/modules/hr/components/employee-leave-workflow-pulse-field";
import { IdentityReveal } from "@/src/modules/hr/components/identity-reveal";
import type { EmployeeProfileRecord } from "@/src/modules/hr/data/get-employee-form-data";
import type { JobChangeLine } from "@/src/modules/hr/data/get-job-changes";
import type { EmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import type { EmployeeFieldAccess } from "@/src/modules/hr/lib/employee-field-access";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import {
  contractLengthLabel,
  enumSentence,
  employeeDetailCount,
  missingEmployeeDetails,
} from "@/src/modules/hr/lib/employee-overview-facts";
import {
  maskIdentityForDisplay,
  type RevealableIdentityField,
} from "@/src/modules/hr/lib/redact-identity";
import {
  isFullEmployee,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";

type EmployeeOverviewProps = {
  employee: EmployeeProfileRecord;
  /** HR manage: Add / Assign links (never on `/me`). */
  canManage?: boolean;
  /** Self-service view at `/me`. */
  isSelfService?: boolean;
  /** HR-only: which leave workflow applies, with Assign. */
  leaveWorkflowAssignment?: EmployeeLeaveWorkflowAssignment | null;
  /** HR-only: planned moves and extra positions still running. */
  jobChanges?: JobChangeLine[];
  /** HR-only: correct or remove the position record made in error. */
  assignmentCorrection?: AssignmentCorrection | null;
  /** Where pay lives for this viewer (footnote), e.g. "Contracts and Payslips". */
  payTabsLabel?: string | null;
  /** The to-do line above already names what is missing. */
  missingShownAbove?: boolean;
  /** Show the "past changes on History" footnote. */
  hasHistoryTab?: boolean;
  /** Field tiers; default full (own record / HR). */
  fieldAccess?: EmployeeFieldAccess;
};

function legalName(employee: EmployeeProfileRecord): string {
  return [employee.firstName, employee.middleName, employee.lastName]
    .filter((part) => part && part.trim())
    .join(" ");
}

function dateOfBirthValue(value: string | null): string | null {
  if (!value) return null;
  const age = ageFromDateOfBirth(value);
  const date = formatDisplayDate(value);
  return age === null ? date : `${date} · ${age}`;
}

function idTypeLabel(value: EmployeeProfileRecord["idType"]): string {
  switch (value) {
    case "NATIONAL_ID":
      return "National ID";
    case "DRIVERS_PERMIT":
      return "Driver's permit";
    case "NON_NATIONAL":
      return "Passport / foreign ID";
    default:
      return "ID number";
  }
}

/** Only the mask leaves the server; Reveal fetches the value with an audit. */
function maskedIdentity(
  employeeId: string,
  field: RevealableIdentityField,
  value: string | null,
  label: string,
  canReveal = true,
) {
  const masked = maskIdentityForDisplay(value);
  if (!masked) return null;
  if (!canReveal) return masked;
  return (
    <IdentityReveal
      employeeId={employeeId}
      field={field}
      masked={masked}
      label={label}
    />
  );
}

function EmploymentCard({
  employee,
  canManage,
  leaveWorkflowAssignment,
  jobChanges,
  assignmentCorrection,
}: {
  employee: EmployeeProfileRecord;
  canManage: boolean;
  leaveWorkflowAssignment: EmployeeLeaveWorkflowAssignment | null;
  jobChanges: JobChangeLine[];
  assignmentCorrection: AssignmentCorrection | null;
}) {
  const contract = employee.currentContract;
  const fullEmployee = isFullEmployee(employee.workforceCategory);
  const probation = resolveProbationStatus(
    contract?.probationEndDate ?? null,
    undefined,
    Boolean(contract?.probationConfirmedOn),
  );
  const category = workforceCategoryBadgeLabel(employee.workforceCategory);
  const length = contract
    ? contractLengthLabel(contract.startDate, contract.endDate)
    : null;
  // The contract's own type (Fixed-term, Permanent…), not the employment
  // type that is already a band chip.
  const type = contract
    ? enumSentence(contract.contractType)
    : enumSentence(employee.employmentType);

  const probationValue = !contract?.probationEndDate ? (
    "None"
  ) : contract.probationConfirmedOn ? (
    `Confirmed ${formatDisplayDate(contract.probationConfirmedOn)}`
  ) : probation.phase === "ended" ? (
    `Ended ${formatDisplayDate(contract.probationEndDate)}`
  ) : (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      Ends {formatDisplayDate(contract.probationEndDate)}
      {probation.daysUntilEnd !== null && probation.daysUntilEnd >= 0 ? (
        <Badge variant="warning">
          {probation.daysUntilEnd} day{probation.daysUntilEnd === 1 ? "" : "s"}
        </Badge>
      ) : null}
    </span>
  );

  const changePosition =
    canManage && fullEmployee
      ? {
          label: employee.position ? "Change position" : "Assign to position",
          href: `/people/employees/${employee.id}/assignments/new`,
        }
      : undefined;

  return (
    <CalmCard
      icon={BriefcaseBusiness}
      title={fullEmployee ? "Employment" : "Engagement"}
      action={changePosition}
      id="employment"
    >
      <DetailList>
        <DetailItem
          label="Contract"
          value={
            contract
              ? [type, length ?? (contract.endDate ? null : "no end date")]
                  .filter(Boolean)
                  .join(" · ")
              : `${type} · no current contract`
          }
        />
        {contract ? (
          <DetailItem
            label="Term"
            value={`${formatDisplayDate(contract.startDate)} – ${
              contract.endDate ? formatDisplayDate(contract.endDate) : "No end date"
            }`}
          />
        ) : null}
        {contract ? <DetailItem label="Probation" value={probationValue} /> : null}
        {jobChanges.map((change) => (
          <DetailItem
            key={change.id}
            label={change.placement === "BESIDE" ? "Also holds" : "Planned change"}
            value={
              <Link href={change.href} className="underline-offset-4 hover:underline">
                {change.placement === "BESIDE" ? change.place : `${change.kind} to ${change.place}`},{" "}
                {change.to ? `${formatDisplayDate(change.from)} to ${formatDisplayDate(change.to)}` : `from ${formatDisplayDate(change.from)}`}{" "}
                <Badge variant={change.problem ? "destructive" : "outline"}>{change.status}</Badge>
              </Link>
            }
          />
        ))}
        {category && employee.workforceCategory !== "BOARD" ? (
          <DetailItem label="Category" value={category} />
        ) : null}
        {employee.terminationDate ? (
          <DetailItem
            label="Termination date"
            value={formatDisplayDate(employee.terminationDate)}
          />
        ) : null}
        {canManage && fullEmployee && leaveWorkflowAssignment ? (
          <EmployeeLeaveWorkflowPulseField
            assignment={leaveWorkflowAssignment}
            canAssign
          />
        ) : null}
      </DetailList>
      {canManage && fullEmployee && assignmentCorrection ? (
        <EmployeeAssignmentCorrection employeeId={employee.id} correction={assignmentCorrection} />
      ) : null}
      {contract ? (
        <SpanBar
          start={contract.startDate}
          end={contract.endDate}
          probationEnd={contract.probationEndDate}
          startLabel={`Started ${formatDisplayDate(contract.startDate)}`}
          endLabel={
            contract.endDate ? `Ends ${formatDisplayDate(contract.endDate)}` : "No end date"
          }
        />
      ) : null}
    </CalmCard>
  );
}

/**
 * Round 4 Overview body for the employee record and My Profile: every fact
 * once. Band = name, job · department, status; quick facts rail = employee #,
 * hire date, contact, manager, leave; this body = the remaining details.
 * Pay lives on the Contracts / Payroll / Payslips tabs, past changes on
 * History.
 */
export function EmployeeProfile({
  employee,
  canManage = false,
  isSelfService = false,
  leaveWorkflowAssignment = null,
  jobChanges = [],
  assignmentCorrection = null,
  payTabsLabel = null,
  missingShownAbove = false,
  hasHistoryTab = false,
  fieldAccess = { personal: true, identityReveal: true },
}: EmployeeOverviewProps) {
  const isBoard = employee.workforceCategory === "BOARD";
  const manage = canManage && !isSelfService;
  // Board members are payroll-only: no new HR actions for them.
  const editHref = manage && !isBoard ? `/people/employees/${employee.id}/edit` : null;
  const missing = missingEmployeeDetails(employee);
  const emergencyContacts = employee.emergencyContacts;
  const hasEmergencyContact = emergencyContacts.length > 0;
  const showEmergencyCard = (fieldAccess.emergency ?? fieldAccess.personal) && (!isBoard || hasEmergencyContact);
  const idLabel = idTypeLabel(employee.idType);

  return (
    <div id="record" className="flex scroll-mt-24 flex-col gap-3.5">
      <MissingDetails
        items={fieldAccess.personal && !missingShownAbove ? missing : []}
        action={editHref ? { label: "Add", href: editHref } : null}
        note={
          isSelfService ? (
            <>
              {employeeDetailCount(employee.workforceCategory) - missing.length} of {employeeDetailCount(employee.workforceCategory)} in place.{" "}
              <Link href="#update-details" className="font-medium text-primary underline-offset-2 hover:underline">
                Add them below
              </Link>
            </>
          ) : null
        }
      />

      {!isBoard || employee.currentContract ? (
        <EmploymentCard
          employee={employee}
          canManage={manage}
          leaveWorkflowAssignment={leaveWorkflowAssignment}
          jobChanges={jobChanges}
          assignmentCorrection={assignmentCorrection}
        />
      ) : null}

      <CalmCard icon={UserRound} title="Personal">
        <DetailList>
          <DetailItem label="Legal name" value={legalName(employee)} />
          {!isBoard || employee.preferredName ? (
            <DetailItem label="Preferred name" value={employee.preferredName} />
          ) : null}
          {fieldAccess.personal ? (
            <>
              <DetailItem
                label="Date of birth"
                value={dateOfBirthValue(employee.dateOfBirth)}
              />
              <DetailItem label="Personal email" value={employee.personalEmail} />
              <DetailItem label="Address" value={employee.address} span={2} />
            </>
          ) : null}
        </DetailList>
        {fieldAccess.personal ? null : (
          <p className="mt-2 text-xs text-muted-foreground" data-testid="personal-tier-hidden">
            {fieldAccess.emergency
              ? "Date of birth, personal email and address are visible to HR and the employee only."
              : "Date of birth, personal email, address and emergency contact are visible to HR and the employee only (the emergency contact also to their manager)."}
          </p>
        )}
      </CalmCard>

      <div className="grid min-w-0 gap-3.5 xl:grid-cols-2">
        {showEmergencyCard ? (
          <CalmCard
            icon={HeartHandshake}
            title={emergencyContacts.length > 1 ? "Emergency contacts" : "Emergency contact"}
          >
            {hasEmergencyContact ? (
              <ol className="divide-y divide-border" data-testid="emergency-contacts-list">
                {emergencyContacts.map((contact, index) => (
                  <li key={index} className="py-2 first:pt-0 last:pb-0">
                    <DetailList columns={2}>
                      <DetailItem
                        label={
                          emergencyContacts.length > 1
                            ? index === 0
                              ? "Primary contact"
                              : `Contact ${index + 1}`
                            : "Name"
                        }
                        value={contact.name}
                        span="full"
                      />
                      <DetailItem label="Relationship" value={contact.relationship} />
                      <DetailItem label="Phone" value={contact.phone} />
                    </DetailList>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyLine
                action={
                  editHref
                    ? { label: "Add emergency contact", href: `${editHref}#emergencyContactName` }
                    : null
                }
              />
            )}
          </CalmCard>
        ) : null}

        <CalmCard
          icon={ShieldCheck}
          title="Identity & statutory"
          className={showEmergencyCard ? undefined : "xl:col-span-2"}
        >
          <DetailList columns={2}>
            <DetailItem
              label="NIS number"
              value={maskedIdentity(employee.id, "nisNumber", employee.nisNumber, "NIS number", fieldAccess.identityReveal)}
            />
            <DetailItem
              label="BIR number"
              value={maskedIdentity(employee.id, "birNumber", employee.birNumber, "BIR number", fieldAccess.identityReveal)}
            />
            <DetailItem
              label={idLabel}
              value={maskedIdentity(employee.id, "idNumber", employee.idNumber, idLabel, fieldAccess.identityReveal)}
            />
          </DetailList>
        </CalmCard>
      </div>

      {payTabsLabel || hasHistoryTab ? (
        <RecordFootnote>
          {payTabsLabel ? (
            <>
              Pay and allowances are on <b>{payTabsLabel}</b>
              {hasHistoryTab ? " · past changes on " : null}
            </>
          ) : hasHistoryTab ? (
            "Past changes are on "
          ) : null}
          {hasHistoryTab ? <b>History</b> : null}.
        </RecordFootnote>
      ) : null}
    </div>
  );
}
