"use server";

import { parsePayBasis } from "@/src/modules/payroll/lib/pay-basis";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";

import type { Prisma } from "@/generated/prisma/client";
import {
  AllowanceFrequency,
  ContractChangeType,
  EmploymentContractType,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { earliestRenewalStartDate } from "@/src/lib/contract-dates";
import {
  SAME_PERIOD_CONTRACT_CHANGE_TYPES,
  effectiveContractOccupancyEnd,
  findConflictingEmployeeContractPeriod,
} from "@/src/lib/contract-overlap";
import {
  ConcurrentChangeError,
  STALE_EDIT_MESSAGE,
  assertClaimed,
  lockAdvisoryXact,
  parseExpectedUpdatedAt,
} from "@/src/lib/db-concurrency";
import { isPayEligibleContractStatus } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { normalizeJobTitle } from "@/src/modules/hr/lib/contract-job-description";
import { isNonEmployeePayee } from "@/src/modules/hr/lib/workforce-category";
import {
  activateEmploymentContractInTransaction,
  applyContractAssignment,
} from "@/src/modules/hr/services/activate-employment-contract";
import {
  AssignEmployeeError,
  syncAssignedEmployeeAccessRoles,
} from "@/src/modules/hr/services/assign-employee-to-position";
import { createContractLeaveBalances } from "@/src/modules/hr/services/create-contract-leave-balances";
import { upsertContractLeaveYears } from "@/src/modules/hr/services/upsert-contract-leave-years";
import { summedEntitlementFromYearRows } from "@/src/modules/hr/lib/contract-leave-years";
import {
  parseContractLeaveYearRowsFromForm,
  parseLeaveMilestoneFields,
} from "@/src/modules/hr/lib/parse-contract-leave-year-form";
import type { LeaveEntitlementOverride } from "@/src/modules/hr/lib/contract-leave-overrides";
import { CurrentSeatMismatchError } from "@/src/modules/hr/lib/current-seat";
import { revalidatePathsAfterContractActivate } from "@/src/modules/hr/lib/revalidate-after-contract-activate";
import { canEditEmploymentContractInPlace } from "@/src/modules/hr/lib/can-edit-employment-contract-in-place";
import {
  CONTRACT_WORKFLOW_SETTING_CODE,
  parseContractWorkflowSettings,
} from "@/src/modules/hr/lib/contract-workflow-settings";
import { viewerAccessFor } from "@/src/modules/employment-config/data/load-employment-config";
import {
  persistContractEmployment,
  prepareContractEmployment,
} from "@/src/modules/employment-config/services/contract-employment";
import { allocateSystemReference } from "@/src/modules/numbering/services/numbering-service";

function toIsoDate(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export type EmploymentContractFormState = {
  status: "idle" | "error" | "conflict";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseDate(value: string): Date | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseDecimal(value: string): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return null;
  }

  return parsed;
}

type SubmittedAllowance = {
  categoryId: string;
  customCategoryName: string;
  amount: string;
  frequency: string;
  isTaxable: boolean;
  includedInGratuity: boolean;
  notes: string;
};

function asBoolean(value: unknown): boolean {
  return value === true || value === "true" || value === "on" || value === 1;
}

function parseAllowances(formData: FormData): SubmittedAllowance[] | null {
  const rawValue = textValue(formData, "allowancesJson");

  if (!rawValue) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(rawValue);

    if (!Array.isArray(parsed)) {
      return null;
    }

    return parsed.map((entry) => {
      const allowance = entry as Partial<SubmittedAllowance>;

      return {
        categoryId:
          typeof allowance.categoryId === "string" ? allowance.categoryId : "",
        customCategoryName:
          typeof allowance.customCategoryName === "string"
            ? allowance.customCategoryName
            : "",
        amount: typeof allowance.amount === "string" ? allowance.amount : "",
        frequency:
          typeof allowance.frequency === "string" ? allowance.frequency : "",
        isTaxable: asBoolean(allowance.isTaxable),
        includedInGratuity: asBoolean(allowance.includedInGratuity),
        notes: typeof allowance.notes === "string" ? allowance.notes : "",
      };
    });
  } catch {
    return null;
  }
}

type SaveIntent = "draft" | "submit" | "activate";

function parseSaveIntent(raw: string): SaveIntent {
  if (raw === "submit" || raw === "activate") {
    return raw;
  }

  return "draft";
}

async function allocateContractNumber(
  organizationId: string,
  transaction: Prisma.TransactionClient,
): Promise<string> {
  return allocateSystemReference(transaction, {
    organizationId,
    sequenceCode: "CONTRACT",
    missingError: "CONTRACT_SEQUENCE_MISSING",
  });
}

export async function createEmploymentContract(
  _previousState: EmploymentContractFormState,
  formData: FormData,
): Promise<EmploymentContractFormState> {
  const actor = await requireActor("contracts.manage", "people.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const employeeId = textValue(formData, "employeeId");
  const sourceContractId = nullableText(formData, "sourceContractId");
  const positionId = nullableText(formData, "positionId");
  // Job descriptions are uploaded documents on the position (v0.47.0): new
  // contracts no longer link a typed description; edits leave the link alone.
  const jobDescriptionId: string | null = null;
  const submittedJobTitle = normalizeJobTitle(textValue(formData, "jobTitle"));
  const employeeUpdatedAt = nullableText(formData, "employeeUpdatedAt");
  const expectedUpdatedAt = parseExpectedUpdatedAt(
    nullableText(formData, "expectedUpdatedAt"),
  );
  let contractNumber = nullableText(formData, "contractNumber");
  const contractTypeValue = textValue(formData, "contractType");
  const changeTypeValue = textValue(formData, "changeType");
  const startDateMode = textValue(formData, "startDateMode");
  const useHireDateAsStart =
    startDateMode === "hire" && sourceContractId === null;
  const submittedStartDate = parseDate(textValue(formData, "startDate"));
  let startDate = useHireDateAsStart ? null : submittedStartDate;
  let endDate = parseDate(textValue(formData, "endDate"));
  const signedDate = parseDate(textValue(formData, "signedDate"));
  const baseSalary = parseDecimal(textValue(formData, "baseSalary"));
  const currency = textValue(formData, "currency").toUpperCase() || "TTD";
  let gratuityEligible = formData.get("gratuityEligible") === "on";
  const gratuityRate = parseDecimal(textValue(formData, "gratuityRate"));
  const gratuityTaxRate = parseDecimal(textValue(formData, "gratuityTaxRate"));
  const documentReference = nullableText(formData, "documentReference");
  const notes = nullableText(formData, "notes");
  const vacationLeaveDaysRaw = textValue(formData, "vacationLeaveDays");
  const sickLeaveDaysRaw = textValue(formData, "sickLeaveDays");
  const fte = parseDecimal(textValue(formData, "fte"));
  const standardHoursPerWeek = parseDecimal(
    textValue(formData, "standardHoursPerWeek"),
  );
  // Pay engine step 5: the rate is per month, per day or per hour.
  const payBasisRaw = textValue(formData, "payBasis");
  const payBasis = payBasisRaw ? parsePayBasis(payBasisRaw) : "SALARIED";
  const hoursPerDayRaw = textValue(formData, "standardHoursPerDay");
  const standardHoursPerDay =
    payBasis && payBasis !== "SALARIED" && hoursPerDayRaw ? parseDecimal(hoursPerDayRaw) : null;
  // Daily and hourly pay only: overtime for salaried staff isn't worked out.
  const overtimePaid = !payBasis || payBasis === "SALARIED" ? true : formData.get("overtimePaid") === "on";
  const probationEndDate = parseDate(textValue(formData, "probationEndDate"));
  const noticePeriodDaysRaw = textValue(formData, "noticePeriodDays");
  const noticePeriodDays =
    noticePeriodDaysRaw.length > 0
      ? Number.parseInt(noticePeriodDaysRaw, 10)
      : null;
  const saveIntent = parseSaveIntent(textValue(formData, "saveIntent"));
  const formMode = textValue(formData, "formMode");
  const isInPlaceEdit = formMode === "edit";

  const allowances = parseAllowances(formData);

  const fieldErrors: Record<string, string> = {};

  function parseNonNegativeLeaveDays(
    raw: string,
    field: string,
    label: string,
  ): number | null {
    if (!raw) {
      return null;
    }

    const parsed = Number(raw);

    if (!Number.isFinite(parsed) || parsed < 0) {
      fieldErrors[field] =
        `Enter a valid non-negative number of ${label} days.`;
      return null;
    }

    return parsed;
  }

  const vacationLeaveDays = parseNonNegativeLeaveDays(
    vacationLeaveDaysRaw,
    "vacationLeaveDays",
    "vacation leave",
  );
  const sickLeaveDays = parseNonNegativeLeaveDays(
    sickLeaveDaysRaw,
    "sickLeaveDays",
    "sick leave",
  );
  const leaveYearRows = parseContractLeaveYearRowsFromForm(
    formData,
    fieldErrors,
  );
  const milestones = parseLeaveMilestoneFields(formData, fieldErrors);
  const yearSums = summedEntitlementFromYearRows(leaveYearRows);
  const yearEntitlementOverrides: LeaveEntitlementOverride[] = [];
  if (yearSums.vacation != null) {
    yearEntitlementOverrides.push({
      leaveTypeCode: "VAC",
      entitlementDays: yearSums.vacation,
    });
  }
  if (yearSums.sick != null) {
    yearEntitlementOverrides.push({
      leaveTypeCode: "SICK",
      entitlementDays: yearSums.sick,
    });
  }
  if (yearSums.personal != null) {
    yearEntitlementOverrides.push({
      leaveTypeCode: "PERSONAL",
      entitlementDays: yearSums.personal,
    });
  }

  if (allowances === null) {
    fieldErrors.allowances = "The allowance information could not be read.";
  }

  if (allowances) {
    allowances.forEach((allowance, index) => {
      const amount = Number(allowance.amount);

      if (
        !allowance.categoryId ||
        (allowance.categoryId === "NEW" &&
          allowance.customCategoryName.trim().length < 2)
      ) {
        fieldErrors[`allowance.${index}.category`] =
          `Select or enter a category for allowance ${index + 1}.`;
      }

      if (!Number.isFinite(amount) || amount <= 0) {
        fieldErrors[`allowance.${index}.amount`] =
          `Enter a valid amount for allowance ${index + 1}.`;
      }

      if (
        !Object.values(AllowanceFrequency).includes(
          allowance.frequency as AllowanceFrequency,
        )
      ) {
        fieldErrors[`allowance.${index}.frequency`] =
          `Select a valid frequency for allowance ${index + 1}.`;
      }
    });
  }

  if (
    !Object.values(EmploymentContractType).includes(
      contractTypeValue as EmploymentContractType,
    )
  ) {
    fieldErrors.contractType = "Select a valid contract type.";
  }

  if (
    !Object.values(ContractChangeType).includes(
      changeTypeValue as ContractChangeType,
    )
  ) {
    fieldErrors.changeType = "Select a valid change type.";
  }

  if (!useHireDateAsStart && !startDate) {
    fieldErrors.startDate = "Enter a valid start date.";
  }

  // End date is optional for employees (open-ended contracts). Non-employee
  // payees still require an engagement end — checked after employee load.
  if (endDate && startDate && endDate < startDate) {
    fieldErrors.endDate = "The end date cannot be before the start date.";
  }

  if (probationEndDate && startDate && probationEndDate < startDate) {
    fieldErrors.probationEndDate =
      "Probation end cannot be before the contract start date.";
  }

  if (probationEndDate && endDate && probationEndDate > endDate) {
    fieldErrors.probationEndDate =
      "Probation end cannot be after the contract end date.";
  }

  // Not known yet is said, never assumed: an empty box alone is an error.
  const salaryUnknown = formData.get("salaryUnknown") === "on";
  if (salaryUnknown ? textValue(formData, "baseSalary") !== "" : baseSalary === null || baseSalary < 0) {
    fieldErrors.baseSalary = salaryUnknown
      ? "Enter the salary or say it is not known yet, not both."
      : "Enter a valid salary.";
  }

  if (!payBasis) {
    fieldErrors.payBasis = "Choose how the rate is paid.";
  } else if (payBasis !== "SALARIED") {
    if (hoursPerDayRaw && (standardHoursPerDay === null || standardHoursPerDay <= 0 || standardHoursPerDay > 24)) {
      fieldErrors.standardHoursPerDay = "Enter the hours in a normal working day, from 0.25 to 24.";
    }
    if (gratuityEligible) {
      fieldErrors.gratuityEligible =
        "Gratuity is worked out from a monthly salary. For daily-paid and hourly-paid contracts it isn't available yet; leave it off.";
    }
  }

  if (!/^[A-Z]{3}$/.test(currency)) {
    fieldErrors.currency = "Currency must use a three-letter code.";
  }

  if (
    gratuityEligible &&
    (gratuityRate === null || gratuityRate < 0 || gratuityRate > 100)
  ) {
    fieldErrors.gratuityRate = "Enter a gratuity rate between 0 and 100.";
  }

  // Flat tax rate is optional/legacy — org GratuityPolicy owns IRD tiered tax.
  if (
    gratuityEligible &&
    gratuityTaxRate !== null &&
    (gratuityTaxRate < 0 || gratuityTaxRate > 100)
  ) {
    fieldErrors.gratuityTaxRate =
      "Enter a gratuity tax rate between 0 and 100, or leave blank to use policy tax.";
  }

  if (
    noticePeriodDaysRaw.length > 0 &&
    (noticePeriodDays === null ||
      !Number.isFinite(noticePeriodDays) ||
      noticePeriodDays < 0)
  ) {
    fieldErrors.noticePeriodDays = "Enter a valid notice period in days.";
  }

  if (fte !== null && (fte <= 0 || fte > 2)) {
    fieldErrors.fte = "Enter an FTE between 0 and 2.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const employee = await prisma.employee.findUnique({
    where: {
      id: employeeId,
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      hireDate: true,
      workforceCategory: true,
      organizationId: true,
      departmentId: true,
      positionId: true,
      updatedAt: true,
      position: {
        select: {
          id: true,
          title: true,
          departmentId: true,
        },
      },
      assignments: {
        where: {
          isCurrent: true,
        },
        orderBy: {
          startDate: "desc",
        },
        take: 1,
        select: {
          id: true,
          positionId: true,
          startDate: true,
          position: {
            select: {
              title: true,
            },
          },
        },
      },
    },
  });

  if (!employee) {
    return {
      status: "error",
      message: "We couldn't find this employee. Their record may have been deleted — refresh the page.",
    };
  }

  if (isNonEmployeePayee(employee.workforceCategory) && !endDate) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        endDate:
          "Agents, board members, and contractors require an engagement end date.",
      },
    };
  }

  if (useHireDateAsStart) {
    startDate = employee.hireDate;

    if (
      submittedStartDate &&
      submittedStartDate.getTime() !== employee.hireDate.getTime()
    ) {
      return {
        status: "error",
        message: "Some details need attention. Check the highlighted boxes and try again.",
        fieldErrors: {
          startDate:
            "When using the hire date, the start date must match the employee’s hire date.",
        },
      };
    }
  }

  if (!startDate) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        startDate: "Enter a valid start date.",
      },
    };
  }

  if (endDate && endDate < startDate) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        endDate: "The end date cannot be before the start date.",
      },
    };
  }

  if (probationEndDate && probationEndDate < startDate) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        probationEndDate:
          "Probation end cannot be before the contract start date.",
      },
    };
  }

  if (probationEndDate && endDate && probationEndDate > endDate) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        probationEndDate:
          "Probation end cannot be after the contract end date.",
      },
    };
  }

  // INITIAL contracts define hire SoT from startDate (synced below).
  // Later contracts cannot start before the established hire date.
  if (
    changeTypeValue !== "INITIAL" &&
    startDate < employee.hireDate
  ) {
    return {
      status: "error",
      message: "The contract cannot begin before the employee’s hire date.",
    };
  }

  let sourceContractJobTitle: string | null = null;

  if (sourceContractId) {
    const sourceContract = await prisma.employmentContract.findFirst({
      where: {
        id: sourceContractId,
        employeeId,
      },
      select: {
        id: true,
        status: true,
        isCurrent: true,
        startDate: true,
        endDate: true,
        terminationDate: true,
        jobTitle: true,
        changeType: true,
        contractNumber: true,
      },
    });

    if (!sourceContract) {
      return {
        status: "error",
        message: "We couldn't use the contract you chose to copy. Refresh the page and choose again.",
      };
    }

    sourceContractJobTitle = sourceContract.jobTitle;

    if (isInPlaceEdit) {
      if (
        !canEditEmploymentContractInPlace({
          status: sourceContract.status,
          isCurrent: sourceContract.isCurrent,
          startDate: sourceContract.startDate,
        })
      ) {
        return {
          status: "error",
          message:
            "Only current or scheduled contracts can be edited in place.",
        };
      }
    }

    const isRenewal =
      changeTypeValue === "RENEWAL" || changeTypeValue === "EXTENSION";

    if (isRenewal && startDate) {
      const earliestStart = earliestRenewalStartDate({
        endDate: sourceContract.endDate?.toISOString().slice(0, 10) ?? null,
        terminationDate:
          sourceContract.terminationDate?.toISOString().slice(0, 10) ?? null,
        status: sourceContract.status,
      });

      if (earliestStart) {
        const startIso = startDate.toISOString().slice(0, 10);

        if (startIso < earliestStart) {
          fieldErrors.startDate = `Renewal start date must be on or after ${earliestStart} so it does not overlap the previous contract.`;
        }
      } else {
        fieldErrors.startDate =
          "The previous contract needs an end or termination date before it can be renewed.";
      }

      if (Object.keys(fieldErrors).length > 0) {
        return {
          status: "error",
          message: "Some details need attention. Check the highlighted boxes and try again.",
          fieldErrors,
        };
      }
    }
  } else if (isInPlaceEdit) {
    return {
      status: "error",
      message: "Edit requires an existing contract.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  let selectedPosition: {
    id: string;
    title: string;
    departmentId: string;
  } | null = null;

  if (positionId) {
    selectedPosition = await prisma.position.findFirst({
      where: {
        id: positionId,
        isActive: true,
        department: {
          organizationId: employee.organizationId,
          isActive: true,
        },
      },
      select: {
        id: true,
        title: true,
        departmentId: true,
      },
    });

    if (!selectedPosition) {
      return {
        status: "error",
        message: "Some details need attention. Check the highlighted boxes and try again.",
        fieldErrors: {
          positionId: "Select a valid active position.",
        },
      };
    }
  }

  const jobTitle =
    submittedJobTitle ||
    selectedPosition?.title ||
    resolveEmployeePositionTitle({
      assignmentPositionTitle: employee.assignments[0]?.position?.title,
      positionTitle: employee.position?.title,
      contractJobTitle: sourceContractJobTitle,
    });

  if (!jobTitle || jobTitle.length < 2) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        positionId:
          "Select a position for this employee before creating a contract.",
        jobTitle:
          "Assign a position to this employee before creating a contract.",
      },
    };
  }

  // Employment configuration: model, required/hidden fields (enforced here,
  // not only in the form), numbering and typed custom values.
  const employment = await prepareContractEmployment({
    formData,
    organizationId: employee.organizationId,
    workforceCategory: employee.workforceCategory,
    inPlaceContractId:
      sourceContractId &&
      (isInPlaceEdit || SAME_PERIOD_CONTRACT_CHANGE_TYPES.has(changeTypeValue))
        ? sourceContractId
        : null,
    sourceContractId,
    standard: {
      endDate,
      contractNumber,
      probationEndDate,
      noticePeriodDays:
        noticePeriodDays !== null && Number.isFinite(noticePeriodDays)
          ? noticePeriodDays
          : null,
      fte,
      standardHoursPerWeek,
      signedDate,
      documentReference,
      notes,
      gratuityEligible,
      contractType: contractTypeValue,
    },
    access: viewerAccessFor(actor.actor, employeeId),
  });

  if (!employment.ok) {
    return {
      status: "error",
      message: employment.message ?? "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: employment.fieldErrors,
    };
  }

  const resolvedContractType = employment.contractType;
  if (employment.clearEndDate) {
    endDate = null;
  }
  if (employment.clearContractNumber) {
    contractNumber = null;
  }
  if (employment.clearGratuity) {
    gratuityEligible = false;
  }

  const proposedPeriod = {
    startDate: toIsoDate(startDate)!,
    endDate: toIsoDate(endDate),
  };

  const existingContracts = await prisma.employmentContract.findMany({
    where: {
      employeeId,
      status: { not: "CANCELLED" },
    },
    select: {
      id: true,
      contractNumber: true,
      startDate: true,
      endDate: true,
      terminationDate: true,
      status: true,
      isCurrent: true,
    },
  });

  const existingPeriods = existingContracts.map((contract) => ({
    id: contract.id,
    contractNumber: contract.contractNumber,
    startDate: toIsoDate(contract.startDate)!,
    endDate: effectiveContractOccupancyEnd({
      endDate: toIsoDate(contract.endDate),
      terminationDate: toIsoDate(contract.terminationDate),
    }),
  }));

  const sourceExists =
    Boolean(sourceContractId) &&
    existingContracts.some((contract) => contract.id === sourceContractId);

  // Mid-term amendments and explicit in-place edits revise the source row —
  // never create a second contract for the same employment period.
  const updateSourceInPlace =
    sourceExists &&
    (isInPlaceEdit || SAME_PERIOD_CONTRACT_CHANGE_TYPES.has(changeTypeValue));

  const conflict = findConflictingEmployeeContractPeriod({
    proposed: proposedPeriod,
    existing: existingPeriods,
    ignoreContractId: updateSourceInPlace ? sourceContractId : null,
  });

  if (conflict) {
    const label = conflict.contractNumber
      ? `contract ${conflict.contractNumber}`
      : "another contract";
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: {
        startDate: `This period overlaps ${label}. Each employee may only have one contract for a given period.`,
        endDate: `This period overlaps ${label}. Adjust the dates or amend the existing contract in place.`,
      },
    };
  }

  // Collective agreement: only when the form has the field (an edit that
  // doesn't show it keeps what the contract had). Must be this organisation's.
  const collectiveAgreementId = formData.has("collectiveAgreementId")
    ? nullableText(formData, "collectiveAgreementId")
    : undefined;
  if (collectiveAgreementId) {
    const agreement = await prisma.collectiveAgreement.findFirst({
      where: { id: collectiveAgreementId, organizationId: employee.organizationId },
      select: { id: true },
    });
    if (!agreement) {
      return {
        status: "error",
        message: "The collective agreement chosen no longer exists. Choose it again.",
      };
    }
  }
  const collectiveAgreementData =
    collectiveAgreementId === undefined ? {} : { collectiveAgreementId };

  const workflowSetting = await prisma.domainSetting.findFirst({
    where: {
      organizationId: employee.organizationId,
      settingCode: CONTRACT_WORKFLOW_SETTING_CODE,
    },
    select: { value: true },
  });
  const workflow = parseContractWorkflowSettings(workflowSetting?.value);

  try {
    if (updateSourceInPlace && sourceContractId) {
      const contract = await prisma.$transaction(
        async (transaction) => {
          const contractUpdateData = {
            ...(isInPlaceEdit && contractNumber
              ? { contractNumber }
              : {}),
            contractType: resolvedContractType,
            changeType: changeTypeValue as ContractChangeType,
            startDate: startDate!,
            endDate: endDate,
            jobTitle: jobTitle!,
            baseSalary,
            currency,
            gratuityEligible,
            gratuityRate: gratuityEligible ? gratuityRate : null,
            gratuityTaxRate:
              gratuityEligible && gratuityTaxRate !== null
                ? gratuityTaxRate
                : null,
            signedDate,
            documentReference,
            notes,
            positionId: selectedPosition?.id ?? employee.positionId,
            departmentId:
              selectedPosition?.departmentId ?? employee.departmentId,
            ...collectiveAgreementData,
            fte,
            standardHoursPerWeek,
            payBasis: payBasis ?? "SALARIED",
            standardHoursPerDay,
            overtimePaid,
            probationEndDate,
            noticePeriodDays:
              noticePeriodDays !== null && Number.isFinite(noticePeriodDays)
                ? noticePeriodDays
                : null,
            vacationLeaveDaysOverride: vacationLeaveDays,
            sickLeaveDaysOverride: sickLeaveDays,
            leaveMilestoneCompletedYears:
              milestones.leaveMilestoneCompletedYears,
            leaveMilestoneAdditionalDays:
              milestones.leaveMilestoneAdditionalDays,
          };

          await lockAdvisoryXact(transaction, "contract-salary", sourceContractId);
          const before = await transaction.employmentContract.findUniqueOrThrow({
            where: { id: sourceContractId },
            select: {
              baseSalary: true,
              status: true,
              salarySteps: { select: { id: true }, take: 1 },
            },
          });
          const salaryMoves =
            (before.baseSalary === null ? null : Number(before.baseSalary)) !==
            baseSalary;
          if (salaryMoves && before.baseSalary !== null) {
            if (baseSalary === null) {
              throw new ConcurrentChangeError(
                "This contract already has a salary. Enter the right one instead.",
              );
            }
            // Payroll has given it dates; overwriting the figure would lose them.
            if (before.salarySteps.length > 0) {
              throw new ConcurrentChangeError(
                "This salary has dates set by Payroll. Change it on their payroll page, from the day it applies.",
              );
            }
          }

          let updated;
          if (expectedUpdatedAt) {
            const claimed = await transaction.employmentContract.updateMany({
              where: {
                id: sourceContractId,
                updatedAt: expectedUpdatedAt,
              },
              data: contractUpdateData,
            });
            assertClaimed(claimed, STALE_EDIT_MESSAGE);
            updated = await transaction.employmentContract.findUniqueOrThrow({
              where: { id: sourceContractId },
            });
          } else {
            updated = await transaction.employmentContract.update({
              where: { id: sourceContractId },
              data: contractUpdateData,
            });
          }

          // Entered after the contract was already running: keep when, so
          // months that went unpaid can be found.
          if (
            before.baseSalary === null &&
            baseSalary !== null &&
            isPayEligibleContractStatus(before.status)
          ) {
            await transaction.contractSalaryStep.create({
              data: {
                organizationId: employee.organizationId,
                employeeId,
                contractId: updated.id,
                effectiveFrom: updated.startDate,
                baseSalary,
                kind: "ENTERED",
                enteredByUserId: actor.actor.userId,
              },
            });
          }

          await transaction.employmentContractAllowance.deleteMany({
            where: { contractId: updated.id },
          });

          for (const allowance of allowances ?? []) {
            let categoryId = allowance.categoryId;

            if (categoryId === "NEW") {
              const customName = allowance.customCategoryName.trim();

              const category = await transaction.allowanceCategory.upsert({
                where: {
                  organizationId_name: {
                    organizationId: employee.organizationId,
                    name: customName,
                  },
                },
                update: {
                  isActive: true,
                },
                create: {
                  organizationId: employee.organizationId,
                  name: customName,
                  isTaxableDefault: allowance.isTaxable,
                  includedInGratuityDefault: allowance.includedInGratuity,
                  isActive: true,
                },
                select: {
                  id: true,
                },
              });

              categoryId = category.id;
            } else {
              const category = await transaction.allowanceCategory.findFirst({
                where: {
                  id: categoryId,
                  organizationId: employee.organizationId,
                  isActive: true,
                },
                select: {
                  id: true,
                },
              });

              if (!category) {
                throw new Error("INVALID_ALLOWANCE_CATEGORY");
              }
            }

            await transaction.employmentContractAllowance.create({
              data: {
                contractId: updated.id,
                categoryId,
                amount: Number(allowance.amount),
                frequency: allowance.frequency as AllowanceFrequency,
                isTaxable: allowance.isTaxable,
                includedInGratuity: allowance.includedInGratuity,
                notes: allowance.notes.trim() || null,
              },
            });
          }

          let finalStatus = updated.status;
          let needsSync = false;

          // In-place edit of an already-active current/scheduled term only
          // updates fields — do not re-run draft/approval activation.
          if (
            !isInPlaceEdit &&
            (saveIntent === "submit" || saveIntent === "activate") &&
            (updated.status === "DRAFT" ||
              updated.status === "APPROVED" ||
              updated.status === "AWAITING_SIGNATURE")
          ) {
            if (
              workflow.mode === "FINAL_APPROVER_POSITION" &&
              workflow.finalApproverPositionId &&
              saveIntent === "submit"
            ) {
              await transaction.employmentContractApprovalStep.deleteMany({
                where: { contractId: updated.id },
              });
              await transaction.employmentContractApprovalStep.create({
                data: {
                  contractId: updated.id,
                  stepNumber: 1,
                  approverPositionId: workflow.finalApproverPositionId,
                  status: "PENDING",
                },
              });

              await transaction.employmentContract.update({
                where: { id: updated.id },
                data: { status: "PENDING_APPROVAL" },
              });
              finalStatus = "PENDING_APPROVAL";
            } else if (saveIntent === "activate") {
              const activation = await activateEmploymentContractInTransaction(
                {
                  contractId: updated.id,
                  employeeId,
                  organizationId: employee.organizationId,
                  actorUserId: actor.actor.userId,
                  audit: metadata,
                  employeeUpdatedAt,
                  applyAssignment: true,
                },
                transaction,
              );
              finalStatus = activation.historical ? "EXPIRED" : "ACTIVE";
              needsSync = activation.needsAccessRoleSync;
            } else {
              await transaction.employmentContract.update({
                where: { id: updated.id },
                data: {
                  status: "APPROVED",
                  approvedAt: new Date(),
                  approvedByUserId: actor.actor.userId,
                },
              });
              finalStatus = "APPROVED";
            }
          }

          await transaction.auditEvent.create({
            data: {
              userId: actor.actor.userId,
              moduleKey: "hr",
              action: isInPlaceEdit ? "UPDATE" : "AMEND",
              entityType: "EmploymentContract",
              entityId: updated.id,
              description: isInPlaceEdit
                ? `Edited employment contract ${updated.contractNumber} in place for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`
                : `Updated employment contract ${updated.contractNumber} in place for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName} (same period).`,
              newValues: {
                employeeId,
                sourceContractId,
                contractNumber: updated.contractNumber,
                contractType: updated.contractType,
                changeType: changeTypeValue,
                status: finalStatus,
                saveIntent,
                samePeriodInPlace: true,
                inPlaceEdit: isInPlaceEdit,
                scheduled: false,
                startDate: updated.startDate,
                endDate: updated.endDate,
                jobTitle,
                baseSalary: baseSalary?.toString() ?? null,
                currency,
                vacationLeaveDaysOverride:
                  vacationLeaveDays?.toString() ?? null,
                sickLeaveDaysOverride: sickLeaveDays?.toString() ?? null,
              },
              ipAddress: metadata.ipAddress,
              userAgent: metadata.userAgent,
              clientHostName: metadata.clientHostName,
            },
          });

          await upsertContractLeaveYears(
            transaction,
            updated.id,
            leaveYearRows,
          );

          await persistContractEmployment(transaction, employment, {
            organizationId: employee.organizationId,
            employeeId,
            contractId: updated.id,
            actorUserId: actor.actor.userId,
            audit: metadata,
          });

          // Keep leave ledgers aligned with leave overrides / period changes.
          // Activate-only paths previously skipped rebuild when balances already
          // existed, so in-place edits left profile leave showing stale days.
          // Open-ended contracts get one leave cycle per leave year.
          if (finalStatus === "ACTIVE") {
            await createContractLeaveBalances(
              updated.id,
              actor.actor.userId,
              yearEntitlementOverrides.length > 0
                ? { entitlementOverrides: yearEntitlementOverrides }
                : undefined,
              transaction,
            );
          }

          // Live current contracts own the org seat — realign assignment cache
          // when in-place edits change position (chart follows contract).
          if (
            isInPlaceEdit &&
            finalStatus === "ACTIVE" &&
            updated.isCurrent
          ) {
            const seatMoved = await applyContractAssignment(transaction, {
              employeeId,
              organizationId: employee.organizationId,
              actorUserId: actor.actor.userId,
              audit: metadata,
              // Seat write may follow other employee updates in this request.
              employeeUpdatedAt: null,
              contract: {
                positionId: updated.positionId,
                departmentId: updated.departmentId,
                jobDescriptionId: updated.jobDescriptionId,
                changeType: updated.changeType,
                startDate: updated.startDate,
              },
              employee: {
                positionId: employee.positionId,
                departmentId: employee.departmentId,
                assignments: employee.assignments.map((assignment) => ({
                  id: assignment.id,
                  positionId: assignment.positionId,
                })),
              },
            });
            if (seatMoved) {
              needsSync = true;
            }
          }

          return {
            ...updated,
            status: finalStatus,
            isCurrent: updated.isCurrent,
            _needsSync: needsSync,
          };
        },
        {
          timeout: 20_000,
        },
      );

      if (contract._needsSync) {
        try {
          await syncAssignedEmployeeAccessRoles(employeeId);
        } catch (syncError) {
          console.error(
            "Contract updated but employee access-role sync failed:",
            syncError,
          );
        }
      }

      if (contract.status === "ACTIVE") {
        try {
          const { syncPayrollReadinessAfterContractActivate } = await import(
            "@/src/modules/hr/services/sync-payroll-readiness-after-activate"
          );
          await syncPayrollReadinessAfterContractActivate({
            employeeId,
            organizationId: employee.organizationId,
            actorUserId: actor.actor.userId,
            contractId: contract.id,
          });
        } catch (payrollError) {
          console.error(
            "Payroll readiness sync failed after same-period amend:",
            payrollError,
          );
        }
      }

      if (isInPlaceEdit) {
        try {
          const { reconcileEmploymentContractsForEmployee } = await import(
            "@/src/modules/hr/services/expire-ended-employment-contracts"
          );
          await reconcileEmploymentContractsForEmployee(employeeId);
        } catch (reconcileError) {
          console.error(
            "Contract reconcile failed after in-place edit:",
            reconcileError,
          );
        }
      }

      revalidatePathsAfterContractActivate(employeeId, contract.id);
      revalidatePath("/people/structure");
      revalidatePath("/people/structure");

      if (positionId) {
        revalidatePath(`/people/structure/positions/${positionId}`);
      }

      redirect(`/people/employees/${employeeId}/contracts/${contract.id}`);
    }

    const contract = await prisma.$transaction(
      async (transaction) => {
        if (!contractNumber && employment.allocateContractNumber) {
          contractNumber = await allocateContractNumber(
            employee.organizationId,
            transaction,
          );
        }

        // INITIAL contract start is the hire-date SoT — keep employee.hireDate aligned.
        if (
          changeTypeValue === "INITIAL" &&
          startDate &&
          startDate.getTime() !== employee.hireDate.getTime()
        ) {
          await transaction.employee.update({
            where: { id: employeeId },
            data: { hireDate: startDate },
          });
        }

        const created = await transaction.employmentContract.create({
          data: {
            employeeId,
            sourceContractId,
            contractNumber,
            contractType: resolvedContractType,
            changeType: changeTypeValue as ContractChangeType,
            status: "DRAFT",
            startDate: startDate!,
            endDate: endDate,
            jobTitle: jobTitle!,
            baseSalary,
            currency,
            gratuityEligible,
            gratuityRate: gratuityEligible ? gratuityRate : null,
            gratuityTaxRate:
              gratuityEligible && gratuityTaxRate !== null
                ? gratuityTaxRate
                : null,
            isCurrent: false,
            signedDate,
            documentReference,
            notes,
            positionId: selectedPosition?.id ?? employee.positionId,
            departmentId:
              selectedPosition?.departmentId ?? employee.departmentId,
            jobDescriptionId,
            ...collectiveAgreementData,
            fte,
            standardHoursPerWeek,
            payBasis: payBasis ?? "SALARIED",
            standardHoursPerDay,
            overtimePaid,
            probationEndDate,
            noticePeriodDays:
              noticePeriodDays !== null && Number.isFinite(noticePeriodDays)
                ? noticePeriodDays
                : null,
            vacationLeaveDaysOverride: vacationLeaveDays,
            sickLeaveDaysOverride: sickLeaveDays,
            leaveMilestoneCompletedYears:
              milestones.leaveMilestoneCompletedYears,
            leaveMilestoneAdditionalDays:
              milestones.leaveMilestoneAdditionalDays,
          },
        });

        await upsertContractLeaveYears(transaction, created.id, leaveYearRows);

        await persistContractEmployment(transaction, employment, {
          organizationId: employee.organizationId,
          employeeId,
          contractId: created.id,
          actorUserId: actor.actor.userId,
          audit: metadata,
        });

        for (const allowance of allowances ?? []) {
          let categoryId = allowance.categoryId;

          if (categoryId === "NEW") {
            const customName = allowance.customCategoryName.trim();

            const category = await transaction.allowanceCategory.upsert({
              where: {
                organizationId_name: {
                  organizationId: employee.organizationId,
                  name: customName,
                },
              },
              update: {
                isActive: true,
              },
              create: {
                organizationId: employee.organizationId,
                name: customName,
                isTaxableDefault: allowance.isTaxable,
                includedInGratuityDefault: allowance.includedInGratuity,
                isActive: true,
              },
              select: {
                id: true,
              },
            });

            categoryId = category.id;
          } else {
            const category = await transaction.allowanceCategory.findFirst({
              where: {
                id: categoryId,
                organizationId: employee.organizationId,
                isActive: true,
              },
              select: {
                id: true,
              },
            });

            if (!category) {
              throw new Error("INVALID_ALLOWANCE_CATEGORY");
            }
          }

          await transaction.employmentContractAllowance.create({
            data: {
              contractId: created.id,
              categoryId,
              amount: Number(allowance.amount),
              frequency: allowance.frequency as AllowanceFrequency,
              isTaxable: allowance.isTaxable,
              includedInGratuity: allowance.includedInGratuity,
              notes: allowance.notes.trim() || null,
            },
          });
        }

        let finalStatus = created.status;

        if (saveIntent === "submit" || saveIntent === "activate") {
          if (
            workflow.mode === "FINAL_APPROVER_POSITION" &&
            workflow.finalApproverPositionId &&
            saveIntent === "submit"
          ) {
            await transaction.employmentContractApprovalStep.create({
              data: {
                contractId: created.id,
                stepNumber: 1,
                approverPositionId: workflow.finalApproverPositionId,
                status: "PENDING",
              },
            });

            await transaction.employmentContract.update({
              where: { id: created.id },
              data: { status: "PENDING_APPROVAL" },
            });
            finalStatus = "PENDING_APPROVAL";
          } else if (saveIntent === "activate") {
            const activation = await activateEmploymentContractInTransaction(
              {
                contractId: created.id,
                employeeId,
                organizationId: employee.organizationId,
                actorUserId: actor.actor.userId,
                audit: metadata,
                employeeUpdatedAt,
                applyAssignment: true,
              },
              transaction,
            );
            finalStatus = activation.historical ? "EXPIRED" : "ACTIVE";

            // Activate builds balances from whole-contract overrides. When year
            // rows supply VAC/SICK/PERSONAL sums, re-apply those for this contract.
            if (
              finalStatus === "ACTIVE" &&
              yearEntitlementOverrides.length > 0
            ) {
              await createContractLeaveBalances(
                created.id,
                actor.actor.userId,
                { entitlementOverrides: yearEntitlementOverrides },
                transaction,
              );
            }

            await transaction.auditEvent.create({
              data: {
                userId: actor.actor.userId,
                moduleKey: "hr",
                action: changeTypeValue === "INITIAL" ? "CREATE" : "AMEND",
                entityType: "EmploymentContract",
                entityId: created.id,
                description: activation.historical
                  ? `Created and recorded historical employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`
                  : activation.scheduled
                    ? `${changeTypeValue === "INITIAL" ? "Created" : "Added"} and scheduled employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`
                    : `${changeTypeValue === "INITIAL" ? "Created" : "Added"} and activated employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`,
                newValues: {
                  employeeId,
                  sourceContractId,
                  contractNumber,
                  contractType: created.contractType,
                  changeType: created.changeType,
                  status: finalStatus,
                  saveIntent,
                  historical: activation.historical,
                  scheduled: activation.scheduled,
                  needsAccessRoleSync: activation.needsAccessRoleSync,
                },
                ipAddress: metadata.ipAddress,
                userAgent: metadata.userAgent,
                clientHostName: metadata.clientHostName,
              },
            });

            return {
              ...created,
              status: finalStatus,
              isCurrent: !activation.historical && !activation.scheduled,
              _needsSync: activation.needsAccessRoleSync,
            };
          } else {
            // Auto-approve path → APPROVED until first signature
            await transaction.employmentContract.update({
              where: { id: created.id },
              data: {
                status: "APPROVED",
                approvedAt: new Date(),
                approvedByUserId: actor.actor.userId,
              },
            });
            finalStatus = "APPROVED";
          }
        }

        await transaction.auditEvent.create({
          data: {
            userId: actor.actor.userId,
            moduleKey: "hr",
            action: changeTypeValue === "INITIAL" ? "CREATE" : "AMEND",
            entityType: "EmploymentContract",
            entityId: created.id,
            description: `${changeTypeValue === "INITIAL" ? "Created" : "Added"} employment contract for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`,
            newValues: {
              employeeId,
              sourceContractId,
              contractNumber,
              contractType: created.contractType,
              changeType: created.changeType,
              status: finalStatus,
              saveIntent,
              startDate: created.startDate,
              endDate: created.endDate,
              jobTitle: created.jobTitle,
              baseSalary: created.baseSalary?.toString() ?? null,
              currency: created.currency,
              isCurrent: false,
              vacationLeaveDays,
              sickLeaveDays,
            },
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
            clientHostName: metadata.clientHostName,
          },
        });

        return { ...created, status: finalStatus, _needsSync: false };
      },
      {
        timeout: 20_000,
      },
    );

    if (contract._needsSync) {
      try {
        await syncAssignedEmployeeAccessRoles(employeeId);
      } catch (syncError) {
        console.error(
          "Contract activated but employee access-role sync failed:",
          syncError,
        );
      }
    }

    if (contract.status === "ACTIVE") {
      try {
        const { syncPayrollReadinessAfterContractActivate } = await import(
          "@/src/modules/hr/services/sync-payroll-readiness-after-activate"
        );
        await syncPayrollReadinessAfterContractActivate({
          employeeId,
          organizationId: employee.organizationId,
          actorUserId: actor.actor.userId,
          contractId: contract.id,
        });
      } catch (payrollError) {
        console.error(
          "Payroll readiness sync failed after create-activate:",
          payrollError,
        );
      }

      try {
        const { notifyContractActivated } = await import(
          "@/src/modules/hr/services/notify-contract-lifecycle"
        );
        const linked = await prisma.employee.findUnique({
          where: { id: employeeId },
          select: {
            employeeNumber: true,
            firstName: true,
            lastName: true,
            user: { select: { id: true } },
          },
        });
        if (linked) {
          await notifyContractActivated({
            contractId: contract.id,
            employeeId,
            employee: {
              employeeNumber: linked.employeeNumber,
              firstName: linked.firstName,
              lastName: linked.lastName,
              userId: linked.user?.id ?? null,
            },
            actorUserId: actor.actor.userId,
          });
        }
      } catch (notifyError) {
        console.error(
          "Employee activate notification failed after create-activate:",
          notifyError,
        );
      }
    }

    revalidatePathsAfterContractActivate(employeeId, contract.id);
    revalidatePath("/people/structure");
    revalidatePath("/people/structure");

    if (positionId) {
      revalidatePath(`/people/structure/positions/${positionId}`);
    }

    redirect(`/people/employees/${employeeId}/contracts/${contract.id}`);
  } catch (error: unknown) {
    unstable_rethrow(error);

    console.error("Unable to create employment contract:", error);

    if (error instanceof Error && error.message === "CONTRACT_SEQUENCE_MISSING") {
      return {
        status: "error",
        message:
          "The CONTRACT numbering sequence is not configured for this organization.",
      };
    }

    if (error instanceof Error && error.message === "INVALID_ALLOWANCE_CATEGORY") {
      return {
        status: "error",
        message: "One of the allowance types you chose isn't available any more. Refresh the page and choose again.",
      };
    }

    if (error instanceof Error && error.message === "INVALID_JOB_TITLE") {
      return {
        status: "error",
        message: "Some details need attention. Check the highlighted boxes and try again.",
        fieldErrors: {
          jobTitle:
            "Enter a job title until a catalog job description is available.",
        },
      };
    }

    if (
      error instanceof Error &&
      error.message.startsWith("CONTRACT_PERIOD_OVERLAP:")
    ) {
      const label = error.message.slice("CONTRACT_PERIOD_OVERLAP:".length);
      return {
        status: "error",
        message: "Some details need attention. Check the highlighted boxes and try again.",
        fieldErrors: {
          startDate: `This period overlaps contract ${label}. Each employee may only have one contract for a given period.`,
          endDate: `This period overlaps contract ${label}. Adjust the dates or amend the existing contract in place.`,
        },
      };
    }

    if (error instanceof ConcurrentChangeError) {
      return {
        status: "error",
        message: error.message,
      };
    }

    if (error instanceof AssignEmployeeError) {
      return {
        status: "error",
        message: error.message,
      };
    }

    if (error instanceof CurrentSeatMismatchError) {
      return {
        status: "error",
        message: error.message,
      };
    }

    return {
      status: "error",
      message:
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "The employment contract could not be saved.",
    };
  }
}
