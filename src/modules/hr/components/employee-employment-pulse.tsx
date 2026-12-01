import Link from "next/link";
import { BriefcaseBusiness } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  activeStateBadgeVariant,
  employmentContractStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import { EmployeeLeaveWorkflowPulseField } from "@/src/modules/hr/components/employee-leave-workflow-pulse-field";
import type { EmployeeProfileRecord } from "@/src/modules/hr/data/get-employee-form-data";
import type { EmployeeLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import type { SelfServiceSupervisorSummary } from "@/src/modules/hr/data/get-self-service-profile-extras";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import {
  isLiveCurrentEmploymentContract,
  isScheduledEmploymentContract,
} from "@/src/modules/hr/lib/should-auto-expire-employment-contract";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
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

export type EmployeeEmploymentPulseProps = {
  employee: EmployeeProfileRecord;
  supervisor?: SelfServiceSupervisorSummary | null;
  /** HR manage CTAs (new contract, people-path admin links). Never on `/me`. */
  canManage?: boolean;
  /** ESS view at `/me` — self-service routes, no people.manage actions. */
  isSelfService?: boolean;
  /**
   * Show base salary / allowances (MoneyAmount). Default: own ESS profile or
   * HR manage. Directory-only viewers without manage do not see pay.
   * ESS mirrors `/me/contracts` + payslips (`people.profile.view_own`).
   */
  showPayAmounts?: boolean;
  /** HR-only: which leave workflow profile applies (+ Assign). */
  leaveWorkflowAssignment?: EmployeeLeaveWorkflowAssignment | null;
};

/**
 * Above-the-fold employment summary: contract status/dates, org line, key pay.
 * ESS (`isSelfService`) is read-only summary with no deep-link buttons.
 */
export function EmployeeEmploymentPulse({
  employee,
  supervisor = null,
  canManage = false,
  isSelfService = false,
  showPayAmounts,
  leaveWorkflowAssignment = null,
}: EmployeeEmploymentPulseProps) {
  const contract = employee.currentContract;
  const fullEmployee = isFullEmployee(employee.workforceCategory);
  const manageActions = canManage && !isSelfService;
  const showLeaveWorkflow =
    Boolean(leaveWorkflowAssignment) && manageActions && fullEmployee;
  const showPay = showPayAmounts ?? (manageActions || isSelfService);
  const contractsHref = `/people/employees/${employee.id}/contracts`;
  const probation = resolveProbationStatus(contract?.probationEndDate ?? null);

  const isLiveCurrent = contract
    ? isLiveCurrentEmploymentContract({
        status: contract.status,
        isCurrent: contract.isCurrent,
      })
    : false;
  const isScheduled = contract
    ? isScheduledEmploymentContract({
        status: contract.status,
        isCurrent: contract.isCurrent,
        startDate: contract.startDate,
      })
    : false;

  const departmentLabel = employee.department
    ? `${employee.department.name}${
        employee.department.code ? ` (${employee.department.code})` : ""
      }`
    : "Unassigned";
  const positionLabel = employee.position
    ? `${employee.position.title}${
        employee.position.code ? ` (${employee.position.code})` : ""
      }`
    : contract?.positionTitle ?? "Unassigned";

  return (
    <section id="employment" className="scroll-mt-24 rounded-xl border border-border bg-card px-5 py-5 shadow-card">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <BriefcaseBusiness className="size-4 text-muted-foreground" />
          <SectionHeading>Current employment</SectionHeading>
        </div>
      </div>

      {!contract ? (
        <p className="text-sm text-muted-foreground">
          No current employment contract is recorded.{" "}
          {manageActions ? (
            <Link
              href={`${contractsHref}/new`}
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              New contract
            </Link>
          ) : null}
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                isLiveCurrent
                  ? activeStateBadgeVariant(true)
                  : employmentContractStatusBadgeVariant(
                      isScheduled ? "APPROVED" : contract.status,
                    )
              }
            >
              {isLiveCurrent
                ? "Current"
                : isScheduled
                  ? "Scheduled"
                  : label(contract.status)}
            </Badge>
            {(probation.phase === "active" ||
              probation.phase === "upcoming") &&
            probation.label ? (
              <Badge variant="warning">{probation.label}</Badge>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {formatDisplayDate(contract.startDate)}
              {" – "}
              {contract.endDate
                ? formatDisplayDate(contract.endDate)
                : "No end date"}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {fullEmployee ? (
              <>
                <div>
                  <p className="text-xs text-muted-foreground">Position</p>
                  <p className="mt-1 text-sm font-medium">{positionLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Department</p>
                  <p className="mt-1 text-sm font-medium">{departmentLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Reports to</p>
                  <p className="mt-1 text-sm font-medium">
                    {formatSupervisorValue(supervisor)}
                  </p>
                </div>
                {showLeaveWorkflow && leaveWorkflowAssignment ? (
                  <EmployeeLeaveWorkflowPulseField
                    assignment={leaveWorkflowAssignment}
                    canAssign
                  />
                ) : null}
              </>
            ) : null}
            {showPay ? (
              <div>
                <p className="text-xs text-muted-foreground">Base salary</p>
                <div className="mt-1">
                  <MoneyAmount
                    value={contract.baseSalary}
                    currency={contract.currency}
                    size="card"
                  />
                </div>
              </div>
            ) : null}
          </div>

          {showPay && contract.allowances.length > 0 ? (
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {contract.allowances.map((allowance) => (
                <div key={allowance.id} className="flex items-baseline gap-2">
                  <span className="text-xs text-muted-foreground">
                    {allowance.categoryName}
                  </span>
                  <MoneyAmount
                    value={allowance.amount}
                    currency={contract.currency}
                    size="sm"
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {!contract && showLeaveWorkflow && leaveWorkflowAssignment ? (
        <div className="mt-4 max-w-sm">
          <EmployeeLeaveWorkflowPulseField
            assignment={leaveWorkflowAssignment}
            canAssign
          />
        </div>
      ) : null}
    </section>
  );
}
