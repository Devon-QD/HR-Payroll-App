import { OPEN_LEAVING_STATUSES, RENEWAL_IN_PROGRESS_STATUSES } from "@/src/core/dashboard/contract-end-rules";
import { confirmedProbationSelect } from "@/src/modules/hr/lib/probation-decision-where";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  annualiseMonthly,
  classifyAllowancePeriod,
  resolveContractAllowanceTreatment,
  storedTreatmentFromFields,
  type StoredAllowanceCategoryTreatment,
} from "@/src/modules/payroll/lib/allowance-classification";
import {
  calculateContractGratuity,
  monthlyEligibleEarnings,
  roundMoney,
} from "@/src/modules/payroll/lib/calculate-gratuity";
import {
  getGratuityFallbackPolicyInput,
  getGratuityPolicyAsOf,
  toGratuityPolicyInput,
} from "@/src/modules/payroll/data/get-gratuity-policy";
import { gratuityEnd, monthsWorked } from "@/src/modules/payroll/lib/gratuity-early-exit";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/lib/employee-position";
import { reconcileEmploymentContractsForEmployee } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { collapseSamePeriodContractHistory } from "@/src/modules/hr/lib/collapse-same-period-contract-history";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { todayIsoDate } from "@/src/lib/today";

export type EmploymentContractListAllowance = {
  categoryName: string;
  amount: string;
  frequency: string;
};

export type EmploymentContractListRecord = {
  id: string;
  contractNumber: string | null;
  contractType: string;
  changeType: string;
  status: string;
  startDate: string;
  endDate: string | null;
  probationEndDate: string | null;
  /** Day the appointment was confirmed after probation. */
  probationConfirmedOn: string | null;
  jobTitle: string;
  /** Empty when it is not known yet, or hidden from the viewer. Never zero for either. */
  baseSalary: string;
  allowanceTotal: string;
  allowanceItems: EmploymentContractListAllowance[];
  currency: string;
  gratuityEligible: boolean;
  gratuityRate: string | null;
  gratuityTaxRate: string | null;
  isCurrent: boolean;
  sourceContractId: string | null;
  signedDate: string | null;
  collectedAt: string | null;
  terminationDate: string | null;
  documentReference: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EmployeeContractHistory = {
  employee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    workforceCategory: string;
    employmentType: string;
    hireDate: string;
    updatedAt: string;
    departmentId: string | null;
    positionId: string | null;
    departmentName: string | null;
    positionTitle: string | null;
  };
  contracts: EmploymentContractListRecord[];
};

function monthlyAllowanceTotal(
  allowances: Array<{
    amount: { toString(): string };
    frequency: string;
  }>,
): string {
  let monthly = 0;

  for (const allowance of allowances) {
    const amount = Number(allowance.amount.toString());
    if (!Number.isFinite(amount) || allowance.frequency === "ONE_TIME") {
      continue;
    }

    monthly += annualizeAllowance(amount, allowance.frequency) / 12;
  }

  return monthly.toFixed(2);
}

function mapContract(contract: {
  id: string;
  contractNumber: string | null;
  contractType: string;
  changeType: string;
  status: string;
  startDate: Date;
  endDate: Date | null;
  probationEndDate?: Date | null;
  probationDecisions?: { decidedOn: Date }[];
  jobTitle: string;
  jobDescription?: { title: string } | null;
  baseSalary: { toString(): string } | null;
  currency: string;
  gratuityEligible: boolean;
  gratuityRate: { toString(): string } | null;
  gratuityTaxRate: { toString(): string } | null;
  isCurrent: boolean;
  sourceContractId?: string | null;
  signedDate: Date | null;
  collectedAt: Date | null;
  terminationDate: Date | null;
  documentReference: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  allowances?: Array<{
    amount: { toString(): string };
    frequency: string;
    category?: { name: string };
  }>;
}): EmploymentContractListRecord {
  const allowances = contract.allowances ?? [];

  return {
    id: contract.id,
    contractNumber: contract.contractNumber,
    contractType: contract.contractType,
    changeType: contract.changeType,
    status: contract.status,
    startDate: contract.startDate.toISOString().slice(0, 10),
    endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
    probationEndDate:
      contract.probationEndDate?.toISOString().slice(0, 10) ?? null,
    probationConfirmedOn:
      contract.probationDecisions?.[0]?.decidedOn.toISOString().slice(0, 10) ?? null,
    jobTitle: contract.jobDescription?.title?.trim() || contract.jobTitle,
    baseSalary: contract.baseSalary?.toString() ?? "",
    allowanceTotal: monthlyAllowanceTotal(allowances),
    allowanceItems: allowances.map((allowance) => ({
      categoryName: allowance.category?.name ?? "Allowance",
      amount: allowance.amount.toString(),
      frequency: allowance.frequency,
    })),
    currency: contract.currency,
    gratuityEligible: contract.gratuityEligible,
    gratuityRate: contract.gratuityRate?.toString() ?? null,
    gratuityTaxRate: contract.gratuityTaxRate?.toString() ?? null,
    isCurrent: contract.isCurrent,
    sourceContractId: contract.sourceContractId ?? null,
    signedDate: contract.signedDate?.toISOString().slice(0, 10) ?? null,
    collectedAt: contract.collectedAt?.toISOString() ?? null,
    // A planned last day on a contract still running (a probation decision) is
    // for HR only: this record also feeds the employee's own pages.
    terminationDate:
      contract.status === "ACTIVE"
        ? null
        : (contract.terminationDate?.toISOString().slice(0, 10) ?? null),
    documentReference: contract.documentReference,
    notes: contract.notes,
    createdAt: contract.createdAt.toISOString(),
    updatedAt: contract.updatedAt.toISOString(),
  };
}

export async function getEmployeeContractHistory(
  employeeId: string,
): Promise<EmployeeContractHistory | null> {
  await reconcileEmploymentContractsForEmployee(employeeId);

  const employee = await prisma.employee.findUnique({
    where: {
      id: employeeId,
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      workforceCategory: true,
      employmentType: true,
      hireDate: true,
      updatedAt: true,
      departmentId: true,
      positionId: true,
      department: {
        select: {
          name: true,
        },
      },
      position: {
        select: {
          title: true,
          jobDescriptions: currentActiveJobDescriptionTitleSelect,
        },
      },
      assignments: {
        where: {
          isCurrent: true,
        },
        take: 1,
        select: {
          jobDescription: {
            select: {
              title: true,
            },
          },
          position: {
            select: {
              title: true,
            },
          },
        },
      },
      contracts: {
        orderBy: [
          {
            isCurrent: "desc",
          },
          {
            startDate: "desc",
          },
          {
            createdAt: "desc",
          },
        ],
        select: {
          id: true,
          contractNumber: true,
          contractType: true,
          changeType: true,
          status: true,
          startDate: true,
          endDate: true,
          probationEndDate: true,
          probationDecisions: confirmedProbationSelect,
          jobTitle: true,
          jobDescription: {
            select: {
              title: true,
            },
          },
          baseSalary: true,
          currency: true,
          gratuityEligible: true,
          gratuityRate: true,
          gratuityTaxRate: true,
          isCurrent: true,
          sourceContractId: true,
          signedDate: true,
          collectedAt: true,
          terminationDate: true,
          documentReference: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
          allowances: {
            orderBy: {
              category: {
                name: "asc",
              },
            },
            select: {
              amount: true,
              frequency: true,
              category: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!employee) {
    return null;
  }

  return {
    employee: {
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      firstName: employee.firstName,
      lastName: employee.lastName,
      workforceCategory: employee.workforceCategory,
      employmentType: employee.employmentType,
      hireDate: employee.hireDate.toISOString().slice(0, 10),
      updatedAt: employee.updatedAt.toISOString(),
      departmentId: employee.departmentId,
      positionId: employee.positionId,
      departmentName: employee.department?.name ?? null,
      positionTitle: resolveEmployeePositionTitle({
        jobDescriptionTitle: attachedJobDescriptionTitle({
          contractTitle: employee.contracts.find(
            (contract) =>
              contract.isCurrent && contract.status === "ACTIVE",
          )?.jobDescription?.title,
          assignmentTitle: employee.assignments[0]?.jobDescription?.title,
          positionTitle: employee.position?.jobDescriptions[0]?.title,
        }),
        assignmentPositionTitle: employee.assignments[0]?.position?.title,
        positionTitle: employee.position?.title,
        contractJobTitle:
          employee.contracts.find(
            (contract) =>
              contract.isCurrent && contract.status === "ACTIVE",
          )?.jobTitle ?? null,
      }),
    },
    contracts: collapseSamePeriodContractHistory(
      employee.contracts.map(mapContract),
    ),
  };
}

export type EmploymentContractProfile = EmploymentContractListRecord & {
  employee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    workforceCategory: string;
    positionId: string | null;
  };
  sourceContract: {
    id: string;
    contractNumber: string | null;
    changeType: string;
    status: string;
    jobTitle: string;
    startDate: string;
    endDate: string | null;
    collectedAt: string | null;
    baseSalary: string;
    currency: string;
  } | null;
  previousVersions: {
    id: string;
    contractNumber: string | null;
    changeType: string;
    status: string;
    jobTitle: string;
    startDate: string;
    endDate: string | null;
    collectedAt: string | null;
    baseSalary: string;
    currency: string;
    isCurrent: boolean;
  }[];
  amendments: {
    id: string;
    contractNumber: string | null;
    changeType: string;
    status: string;
    startDate: string;
  }[];
  amendedAfterCollection: boolean;
  terminationReason: string | null;
  noticePeriodDays: number | null;
  fte: string | null;
  standardHoursPerWeek: string | null;
  /** How the rate is paid: baseSalary is per month, per day or per hour. */
  payBasis: "SALARIED" | "DAILY" | "HOURLY";
  standardHoursPerDay: string | null;
  /** False when the contract pays no overtime (daily and hourly pay). */
  overtimePaid: boolean;
  jobDescriptionId: string | null;
  collectiveAgreementId: string | null;
  positionId: string | null;
  approvedAt: string | null;
  employeeSignedAt: string | null;
  orgSignedAt: string | null;
  activatedAt: string | null;
  documentStorageKey: string | null;
  documentFileName: string | null;
  documentMimeType: string | null;
  documentSize: number | null;
  storedFileId: string | null;
  vacationLeaveDaysOverride: string | null;
  sickLeaveDaysOverride: string | null;
  leaveMilestoneCompletedYears: number | null;
  leaveMilestoneAdditionalDays: string | null;
  leaveYears: {
    yearIndex: number;
    periodStart: string;
    periodEnd: string | null;
    vacationDays: string | null;
    personalDays: string | null;
    additionalVacationDays: string | null;
    sickDays: string | null;
  }[];
  allowances: {
    id: string;
    categoryId: string;
    categoryName: string;
    amount: string;
    frequency: string;
    isTaxable: boolean;
    includedInGratuity: boolean;
    notes: string | null;
    categoryTreatment: StoredAllowanceCategoryTreatment | null;
  }[];
};

export async function getEmploymentContractProfile(
  employeeId: string,
  contractId: string,
): Promise<EmploymentContractProfile | null> {
  const contract = await prisma.employmentContract.findFirst({
    where: {
      id: contractId,
      employeeId,
    },
    select: {
      id: true,
      contractNumber: true,
      contractType: true,
      changeType: true,
      status: true,
      startDate: true,
      endDate: true,
      jobTitle: true,
      jobDescription: {
        select: {
          title: true,
        },
      },
      baseSalary: true,
      currency: true,
      gratuityEligible: true,
      gratuityRate: true,
      gratuityTaxRate: true,
      isCurrent: true,
      sourceContractId: true,
      signedDate: true,
      collectedAt: true,
      terminationDate: true,
      terminationReason: true,
      documentReference: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      probationEndDate: true,
          probationDecisions: confirmedProbationSelect,
      noticePeriodDays: true,
      fte: true,
      standardHoursPerWeek: true,
      payBasis: true,
      standardHoursPerDay: true,
      overtimePaid: true,
      jobDescriptionId: true,
      collectiveAgreementId: true,
      positionId: true,
      approvedAt: true,
      employeeSignedAt: true,
      orgSignedAt: true,
      activatedAt: true,
      documentStorageKey: true,
      documentFileName: true,
      documentMimeType: true,
      documentSize: true,
      storedFileId: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      leaveMilestoneCompletedYears: true,
      leaveMilestoneAdditionalDays: true,
      leaveYears: {
        orderBy: { yearIndex: "asc" },
        select: {
          yearIndex: true,
          periodStart: true,
          periodEnd: true,
          vacationDays: true,
          personalDays: true,
          additionalVacationDays: true,
          sickDays: true,
        },
      },
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          workforceCategory: true,
          positionId: true,
        },
      },
      sourceContract: {
        select: {
          id: true,
          contractNumber: true,
          changeType: true,
          status: true,
          jobTitle: true,
          jobDescription: {
            select: {
              title: true,
            },
          },
          startDate: true,
          endDate: true,
          collectedAt: true,
          baseSalary: true,
          currency: true,
          sourceContractId: true,
        },
      },
      allowances: {
        orderBy: {
          category: {
            name: "asc",
          },
        },
        select: {
          id: true,
          categoryId: true,
          amount: true,
          frequency: true,
          isTaxable: true,
          includedInGratuity: true,
          notes: true,
          category: {
            select: {
              name: true,
              isTaxableDefault: true,
              taxClassification: true,
              payeApplicable: true,
              nisApplicable: true,
              healthApplicable: true,
              approvedExemptLimitMonthly: true,
              birApprovalReference: true,
              effectiveFrom: true,
              effectiveTo: true,
              exemptionRequiresApproval: true,
              subjectToTravellingDispensationCeiling: true,
              td4Category: true,
            },
          },
        },
      },
      amendments: {
        orderBy: {
          startDate: "desc",
        },
        select: {
          id: true,
          contractNumber: true,
          changeType: true,
          status: true,
          startDate: true,
        },
      },
    },
  });

  if (!contract) {
    return null;
  }

  const previousVersions: EmploymentContractProfile["previousVersions"] = [];

  // Amendment history only — stop at renewal/extension boundaries so prior
  // employment periods stay out of this list.
  const amendmentChangeTypes = new Set([
    "AMENDMENT",
    "SALARY_ADJUSTMENT",
    "POSITION_CHANGE",
  ]);

  let linkChangeType: string = contract.changeType;
  let walkId = contract.sourceContract?.id ?? null;

  while (walkId) {
    if (!amendmentChangeTypes.has(linkChangeType)) {
      break;
    }

    const previous = await prisma.employmentContract.findFirst({
      where: {
        id: walkId,
        employeeId,
      },
      select: {
        id: true,
        contractNumber: true,
        changeType: true,
        status: true,
        jobTitle: true,
        jobDescription: {
          select: {
            title: true,
          },
        },
        startDate: true,
        endDate: true,
        collectedAt: true,
        baseSalary: true,
        currency: true,
        isCurrent: true,
        sourceContractId: true,
      },
    });

    if (!previous) {
      break;
    }

    previousVersions.push({
      id: previous.id,
      contractNumber: previous.contractNumber,
      changeType: previous.changeType,
      status: previous.status,
      jobTitle: previous.jobDescription?.title?.trim() || previous.jobTitle,
      startDate: previous.startDate.toISOString().slice(0, 10),
      endDate: previous.endDate?.toISOString().slice(0, 10) ?? null,
      collectedAt: previous.collectedAt?.toISOString() ?? null,
      baseSalary: previous.baseSalary?.toString() ?? "",
      currency: previous.currency,
      isCurrent: previous.isCurrent,
    });

    linkChangeType = previous.changeType;
    walkId = previous.sourceContractId;
  }

  const amendedAfterCollection =
    Boolean(contract.sourceContract?.collectedAt) &&
    ["AMENDMENT", "SALARY_ADJUSTMENT", "POSITION_CHANGE", "EXTENSION"].includes(
      contract.changeType,
    );

  return {
    ...mapContract(contract),
    employee: contract.employee,
    terminationReason: contract.terminationReason,
    amendedAfterCollection,
    noticePeriodDays: contract.noticePeriodDays,
    fte: contract.fte?.toString() ?? null,
    standardHoursPerWeek: contract.standardHoursPerWeek?.toString() ?? null,
    payBasis: contract.payBasis,
    standardHoursPerDay: contract.standardHoursPerDay?.toString() ?? null,
    overtimePaid: contract.overtimePaid,
    jobDescriptionId: contract.jobDescriptionId,
    collectiveAgreementId: contract.collectiveAgreementId,
    positionId: contract.positionId ?? contract.employee.positionId,
    approvedAt: contract.approvedAt?.toISOString() ?? null,
    employeeSignedAt: contract.employeeSignedAt?.toISOString() ?? null,
    orgSignedAt: contract.orgSignedAt?.toISOString() ?? null,
    activatedAt: contract.activatedAt?.toISOString() ?? null,
    documentStorageKey: contract.documentStorageKey,
    documentFileName: contract.documentFileName,
    documentMimeType: contract.documentMimeType,
    documentSize: contract.documentSize,
    storedFileId: contract.storedFileId,
    vacationLeaveDaysOverride:
      contract.vacationLeaveDaysOverride?.toString() ?? null,
    sickLeaveDaysOverride: contract.sickLeaveDaysOverride?.toString() ?? null,
    leaveMilestoneCompletedYears: contract.leaveMilestoneCompletedYears,
    leaveMilestoneAdditionalDays:
      contract.leaveMilestoneAdditionalDays?.toString() ?? null,
    leaveYears: contract.leaveYears.map((year) => ({
      yearIndex: year.yearIndex,
      periodStart: year.periodStart.toISOString().slice(0, 10),
      periodEnd: year.periodEnd?.toISOString().slice(0, 10) ?? null,
      vacationDays: year.vacationDays?.toString() ?? null,
      personalDays: year.personalDays?.toString() ?? null,
      additionalVacationDays:
        year.additionalVacationDays?.toString() ?? null,
      sickDays: year.sickDays?.toString() ?? null,
    })),
    previousVersions,
    allowances: contract.allowances.map((allowance) => ({
      id: allowance.id,
      categoryId: allowance.categoryId,
      categoryName: allowance.category.name,
      amount: allowance.amount.toString(),
      frequency: allowance.frequency,
      isTaxable: allowance.isTaxable,
      includedInGratuity: allowance.includedInGratuity,
      notes: allowance.notes,
      categoryTreatment: storedTreatmentFromFields(allowance.category),
    })),
    sourceContract: contract.sourceContract
      ? {
          id: contract.sourceContract.id,
          contractNumber: contract.sourceContract.contractNumber,
          changeType: contract.sourceContract.changeType,
          status: contract.sourceContract.status,
          jobTitle: contract.sourceContract.jobTitle,
          startDate: contract.sourceContract.startDate
            .toISOString()
            .slice(0, 10),
          endDate:
            contract.sourceContract.endDate?.toISOString().slice(0, 10) ?? null,
          collectedAt:
            contract.sourceContract.collectedAt?.toISOString() ?? null,
          baseSalary: contract.sourceContract.baseSalary?.toString() ?? "",
          currency: contract.sourceContract.currency,
        }
      : null,
    amendments: contract.amendments.map((amendment) => ({
      id: amendment.id,
      contractNumber: amendment.contractNumber,
      changeType: amendment.changeType,
      status: amendment.status,
      startDate: amendment.startDate.toISOString().slice(0, 10),
    })),
  };
}

export type ContractMonitoringRecord = {
  id: string;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  workforceCategory: string;
  contractNumber: string | null;
  positionTitle: string;
  contractType: string;
  status: string;
  startDate: string;
  endDate: string | null;
  probationEndDate: string | null;
  probationConfirmedOn: string | null;
  baseSalary: string;
  /** baseSalary is per month, per day or per hour. */
  payBasis: "SALARIED" | "DAILY" | "HOURLY";
  currency: string;
  isCurrent: boolean;
  /** Its end is already decided: a renewal is under way or the person is leaving. */
  endSettled: boolean;
  daysUntilExpiry: number | null;
  daysUntilProbationEnd: number | null;
  expiryCategory:
    | "EXPIRED"
    | "WITHIN_30_DAYS"
    | "WITHIN_60_DAYS"
    | "WITHIN_90_DAYS"
    | "LATER"
    | "NO_END_DATE";
  probationCategory:
    | "ENDED"
    /** Ends within the probation warning window (Settings → Employment setup). */
    | "ENDING_SOON"
    | "LATER"
    | "CONFIRMED"
    | "NO_PROBATION";
  gratuityEligible: boolean;
  estimatedGrossEarnings: string | null;
  estimatedGrossGratuity: string | null;
  estimatedTax: string | null;
  estimatedNetGratuity: string | null;
};

export type ContractMonitoringDashboard = {
  contracts: ContractMonitoringRecord[];
  summary: {
    active: number;
    pendingApproval: number;
    awaitingSignature: number;
    draft: number;
    expiringWithin30Days: number;
    expiringWithin60Days: number;
    expiringWithin90Days: number;
    /** Ended undecided, or ending within the probation warning window. */
    probationEndingSoon: number;
    expired: number;
    missingEndDate: number;
    estimatedNetGratuityExposure: string;
  };
};

function contractExpiryCategory(
  daysUntilExpiry: number | null,
): ContractMonitoringRecord["expiryCategory"] {
  if (daysUntilExpiry === null) {
    return "NO_END_DATE";
  }

  if (daysUntilExpiry < 0) {
    return "EXPIRED";
  }

  if (daysUntilExpiry <= 30) {
    return "WITHIN_30_DAYS";
  }

  if (daysUntilExpiry <= 60) {
    return "WITHIN_60_DAYS";
  }

  if (daysUntilExpiry <= 90) {
    return "WITHIN_90_DAYS";
  }

  return "LATER";
}

function probationMonitorCategory(
  daysUntilProbationEnd: number | null,
  confirmed: boolean,
  warningDays: number,
): ContractMonitoringRecord["probationCategory"] {
  if (daysUntilProbationEnd === null) {
    return "NO_PROBATION";
  }

  if (confirmed) {
    return "CONFIRMED";
  }

  if (daysUntilProbationEnd < 0) {
    return "ENDED";
  }

  if (daysUntilProbationEnd <= warningDays) {
    return "ENDING_SOON";
  }

  return "LATER";
}

export async function getContractMonitoringDashboard(): Promise<ContractMonitoringDashboard> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return {
      contracts: [],
      summary: {
        active: 0,
        pendingApproval: 0,
        awaitingSignature: 0,
        draft: 0,
        expiringWithin30Days: 0,
        expiringWithin60Days: 0,
        expiringWithin90Days: 0,
        probationEndingSoon: 0,
        expired: 0,
        missingEndDate: 0,
        estimatedNetGratuityExposure: "0.00",
      },
    };
  }

  const contracts = await prisma.employmentContract.findMany({
    where: {
      employee: {
        organizationId: organization.id,
        // Board engagements are payroll's (Payroll → Board members).
        ...staffOnlyEmployeeWhere(),
      },
    },
    orderBy: [
      {
        isCurrent: "desc",
      },
      {
        endDate: "asc",
      },
      {
        startDate: "desc",
      },
    ],
    select: {
      id: true,
      contractNumber: true,
      contractType: true,
      status: true,
      startDate: true,
      endDate: true,
      terminationDate: true,
      gratuitySettlement: { select: { earlyExitGratuity: true } },
      probationEndDate: true,
          probationDecisions: confirmedProbationSelect,
      jobTitle: true,
      jobDescription: {
        select: {
          title: true,
        },
      },
      baseSalary: true,
      payBasis: true,
      currency: true,
      gratuityEligible: true,
      gratuityRate: true,
      gratuityTaxRate: true,
      isCurrent: true,
      _count: {
        select: {
          amendments: {
            where: {
              changeType: { in: ["RENEWAL", "EXTENSION"] },
              status: { in: [...RENEWAL_IN_PROGRESS_STATUSES] },
            },
          },
        },
      },
      allowances: {
        select: {
          amount: true,
          frequency: true,
          includedInGratuity: true,
        },
      },
      employee: {
        select: {
          id: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          workforceCategory: true,
          _count: { select: { offboardingCases: { where: { status: { in: [...OPEN_LEAVING_STATUSES] } } } } },
          position: {
            select: {
              title: true,
              jobDescriptions: currentActiveJobDescriptionTitleSelect,
            },
          },
          assignments: {
            where: {
              isCurrent: true,
            },
            take: 1,
            select: {
              jobDescription: {
                select: {
                  title: true,
                },
              },
              position: {
                select: {
                  title: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const probationWarningDays = await getProbationWarningDays(organization.id);

  const policyCache = new Map<
    string,
    Awaited<ReturnType<typeof getGratuityPolicyAsOf>>
  >();

  async function policyAsOfCached(endDate: Date) {
    const key = endDate.toISOString().slice(0, 10);
    if (policyCache.has(key)) {
      return policyCache.get(key) ?? null;
    }
    const policy = await getGratuityPolicyAsOf(endDate);
    policyCache.set(key, policy);
    return policy;
  }

  const records = await Promise.all(
    contracts.map(async (contract) => {
    let daysUntilExpiry: number | null = null;
    let daysUntilProbationEnd: number | null = null;

    if (contract.endDate) {
      const endDate = new Date(contract.endDate);
      endDate.setUTCHours(0, 0, 0, 0);

      daysUntilExpiry = Math.ceil(
        (endDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
      );
    }

    if (contract.probationEndDate) {
      const probationEnd = new Date(contract.probationEndDate);
      probationEnd.setUTCHours(0, 0, 0, 0);

      daysUntilProbationEnd = Math.ceil(
        (probationEnd.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
      );
    }

    let estimatedGrossEarnings: number | null = null;
    let estimatedGrossGratuity: number | null = null;
    let estimatedTax: number | null = null;
    let estimatedNetGratuity: number | null = null;

    const gratuityTo = gratuityEnd(contract);
    const noGratuity =
      gratuityTo.early && contract.gratuitySettlement?.earlyExitGratuity === "NONE";
    if (contract.gratuityEligible && contract.baseSalary && contract.endDate && gratuityTo.end && !noGratuity) {
      const policyRecord = await policyAsOfCached(gratuityTo.end);
      const policy = policyRecord
        ? toGratuityPolicyInput(policyRecord)
        : (await getGratuityFallbackPolicyInput());
      const estimate = calculateContractGratuity({
        startDate: contract.startDate,
        endDate: gratuityTo.end,
        serviceMonths: gratuityTo.early ? monthsWorked(contract.startDate, gratuityTo.end) : null,
        baseSalary: contract.baseSalary.toString(),
        allowances: contract.allowances.map((allowance) => ({
          amount: allowance.amount.toString(),
          frequency: allowance.frequency,
          includedInGratuity: allowance.includedInGratuity,
        })),
        ratePercent: contract.gratuityRate?.toString() ?? null,
        policy,
      });

      estimatedGrossEarnings = estimate.estimatedGrossEarnings;
      estimatedGrossGratuity = estimate.estimatedGrossGratuity;
      estimatedTax = estimate.estimatedTax;
      estimatedNetGratuity = estimate.estimatedNetGratuity;
    }

    const positionTitle = contract.isCurrent
      ? resolveEmployeePositionTitle({
          jobDescriptionTitle: attachedJobDescriptionTitle({
            contractTitle: contract.jobDescription?.title,
            assignmentTitle:
              contract.employee.assignments[0]?.jobDescription?.title,
            positionTitle:
              contract.employee.position?.jobDescriptions?.[0]?.title,
          }),
          assignmentPositionTitle:
            contract.employee.assignments[0]?.position?.title,
          positionTitle: contract.employee.position?.title,
          contractJobTitle: contract.jobTitle,
        }) ?? (contract.jobDescription?.title?.trim() || contract.jobTitle)
      : contract.jobDescription?.title?.trim() || contract.jobTitle;

    return {
      id: contract.id,
      employeeId: contract.employee.id,
      employeeNumber: contract.employee.employeeNumber,
      employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
      workforceCategory: contract.employee.workforceCategory,
      contractNumber: contract.contractNumber,
      positionTitle,
      contractType: contract.contractType,
      status: contract.status,
      startDate: contract.startDate.toISOString().slice(0, 10),
      endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
      probationEndDate:
        contract.probationEndDate?.toISOString().slice(0, 10) ?? null,
      probationConfirmedOn:
        contract.probationDecisions[0]?.decidedOn.toISOString().slice(0, 10) ?? null,
      baseSalary: contract.baseSalary?.toString() ?? "",
      payBasis: contract.payBasis,
      currency: contract.currency,
      isCurrent: contract.isCurrent,
      endSettled: contract._count.amendments > 0 || contract.employee._count.offboardingCases > 0,
      daysUntilExpiry,
      daysUntilProbationEnd,
      expiryCategory: contractExpiryCategory(daysUntilExpiry),
      probationCategory: probationMonitorCategory(daysUntilProbationEnd, contract.probationDecisions.length > 0, probationWarningDays),
      gratuityEligible: contract.gratuityEligible,
      estimatedGrossEarnings: estimatedGrossEarnings?.toFixed(2) ?? null,
      estimatedGrossGratuity: estimatedGrossGratuity?.toFixed(2) ?? null,
      estimatedTax: estimatedTax?.toFixed(2) ?? null,
      estimatedNetGratuity: estimatedNetGratuity?.toFixed(2) ?? null,
    } satisfies ContractMonitoringRecord;
  }),
  );

  const currentRecords = records.filter((contract) => contract.isCurrent);

  const estimatedNetGratuityExposure = currentRecords.reduce(
    (total, contract) => total + Number(contract.estimatedNetGratuity ?? 0),
    0,
  );

  return {
    contracts: records,
    summary: {
      active: currentRecords.filter((contract) => contract.status === "ACTIVE")
        .length,
      pendingApproval: records.filter(
        (contract) => contract.status === "PENDING_APPROVAL",
      ).length,
      awaitingSignature: records.filter(
        (contract) =>
          contract.status === "APPROVED" ||
          contract.status === "AWAITING_SIGNATURE",
      ).length,
      draft: records.filter((contract) => contract.status === "DRAFT").length,
      expiringWithin30Days: currentRecords.filter(
        (contract) => contract.expiryCategory === "WITHIN_30_DAYS",
      ).length,
      expiringWithin60Days: currentRecords.filter(
        (contract) => contract.expiryCategory === "WITHIN_60_DAYS",
      ).length,
      expiringWithin90Days: currentRecords.filter(
        (contract) => contract.expiryCategory === "WITHIN_90_DAYS",
      ).length,
      probationEndingSoon: currentRecords.filter(
        (contract) =>
          contract.isCurrent &&
          (contract.probationCategory === "ENDING_SOON" ||
            contract.probationCategory === "ENDED"),
      ).length,
      expired: records.filter(
        (contract) =>
          contract.expiryCategory === "EXPIRED" ||
          contract.status === "EXPIRED" ||
          contract.status === "TERMINATED",
      ).length,
      missingEndDate: currentRecords.filter(
        (contract) => contract.expiryCategory === "NO_END_DATE",
      ).length,
      estimatedNetGratuityExposure: estimatedNetGratuityExposure.toFixed(2),
    },
  };
}

export type AllowanceCategoryRecord = {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  isTaxableDefault: boolean;
  includedInGratuityDefault: boolean;
};

export async function getAllowanceCategories(): Promise<
  AllowanceCategoryRecord[]
> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  return prisma.allowanceCategory.findMany({
    where: {
      organizationId: organization.id,
      isActive: true,
    },
    orderBy: {
      name: "asc",
    },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      isTaxableDefault: true,
      includedInGratuityDefault: true,
    },
  });
}

export type ContractCompensationSummary = {
  /** Null with the totals below when the salary is not known yet. */
  monthlyBaseSalary: string | null;
  monthlyRecurringAllowances: string;
  annualRecurringAllowances: string;
  oneTimeAllowances: string;
  monthlyGrossCompensation: string | null;
  annualGrossCompensation: string | null;
  taxableAllowanceAnnualTotal: string;
  nonTaxableAllowanceAnnualTotal: string;
  /**
   * TT gratuity eligible gross for the contract term when an end date exists
   * (monthly eligible × inclusive months). Otherwise annualized monthly
   * eligible (× 12) as a provisional base.
   */
  gratuityEligibleAnnualEarnings: string | null;
  contractMonths: string | null;
  estimatedGrossEarnings: string | null;
  estimatedGrossGratuity: string | null;
  estimatedTax: string | null;
  estimatedNetGratuity: string | null;
};

function annualizeAllowance(amount: number, frequency: string): number {
  switch (frequency) {
    case "WEEKLY":
      return amount * 52;
    case "BIWEEKLY":
      return amount * 26;
    case "PER_PAY_PERIOD":
      return amount * 12;
    case "ANNUAL":
      return amount;
    case "ONE_TIME":
      return 0;
    default:
      return amount * 12;
  }
}

export async function calculateContractCompensation(contract: {
  baseSalary: string;
  startDate: string;
  endDate: string | null;
  /** Null while a planned last day is still private to HR. */
  terminationDate?: string | null;
  gratuityEligible: boolean;
  gratuityRate: string | null;
  gratuityTaxRate: string | null;
  allowances: {
    amount: string;
    frequency: string;
    isTaxable: boolean;
    includedInGratuity: boolean;
    categoryTreatment?: StoredAllowanceCategoryTreatment | null;
  }[];
}): Promise<ContractCompensationSummary> {
  const salaryKnown = contract.baseSalary !== "";
  const monthlyBaseSalary = Number(contract.baseSalary);

  let annualRecurringAllowances = 0;
  let oneTimeAllowances = 0;
  let taxableAllowanceAnnualTotal = 0;
  let nonTaxableAllowanceAnnualTotal = 0;

  for (const allowance of contract.allowances) {
    const amount = Number(allowance.amount);

    if (allowance.frequency === "ONE_TIME") {
      oneTimeAllowances += amount;
      continue;
    }

    const annualValue = annualizeAllowance(amount, allowance.frequency);

    annualRecurringAllowances += annualValue;

    if (allowance.categoryTreatment && allowance.frequency === "MONTHLY") {
      const split = classifyAllowancePeriod({
        ...resolveContractAllowanceTreatment({
          contractIsTaxable: allowance.isTaxable,
          asOf: todayIsoDate(),
          category: allowance.categoryTreatment,
        }),
        amount,
      });
      taxableAllowanceAnnualTotal += annualiseMonthly(split.payeTaxable);
      nonTaxableAllowanceAnnualTotal += annualiseMonthly(split.nonTaxable);
    } else if (allowance.isTaxable) {
      taxableAllowanceAnnualTotal += annualValue;
    } else {
      nonTaxableAllowanceAnnualTotal += annualValue;
    }
  }

  const monthlyRecurringAllowances = annualRecurringAllowances / 12;

  const monthlyGrossCompensation =
    monthlyBaseSalary + monthlyRecurringAllowances;

  const annualBaseSalary = monthlyBaseSalary * 12;

  const annualGrossCompensation =
    annualBaseSalary + annualRecurringAllowances + oneTimeAllowances;

  // Same monthly eligible base as TT PCT_OF_TERM_EARNINGS (calculate-gratuity).
  const monthlyGratuityEligible = monthlyEligibleEarnings(
    monthlyBaseSalary,
    contract.allowances,
  );
  // Provisional annualized figure when term length is unknown.
  let gratuityEligibleAnnualEarnings = roundMoney(
    monthlyGratuityEligible * 12,
  );

  let contractMonths: string | null = null;
  let estimatedGrossEarnings: string | null = null;
  let estimatedGrossGratuity: string | null = null;
  let estimatedTax: string | null = null;
  let estimatedNetGratuity: string | null = null;

  if (contract.endDate && salaryKnown) {
    const startDate = new Date(`${contract.startDate}T00:00:00.000Z`);
    const fullTerm = new Date(`${contract.endDate}T00:00:00.000Z`);
    const { end, early } = gratuityEnd({
      endDate: fullTerm,
      terminationDate: contract.terminationDate
        ? new Date(`${contract.terminationDate}T00:00:00.000Z`)
        : null,
    });
    const asOf = end ?? fullTerm;
    const policyRecord = await getGratuityPolicyAsOf(asOf);
    const policy = policyRecord
      ? toGratuityPolicyInput(policyRecord)
      : (await getGratuityFallbackPolicyInput());
    const estimate = calculateContractGratuity({
      startDate,
      endDate: asOf,
      serviceMonths: early ? monthsWorked(startDate, asOf) : null,
      baseSalary: contract.baseSalary,
      allowances: contract.allowances,
      ratePercent: contract.gratuityRate,
      policy,
    });

    // TT eligible gross for the term — the total the rate% is applied to.
    gratuityEligibleAnnualEarnings = estimate.estimatedGrossEarnings;

    if (contract.gratuityEligible) {
      contractMonths = String(estimate.contractMonths);
      estimatedGrossEarnings = estimate.estimatedGrossEarnings.toFixed(2);
      estimatedGrossGratuity = estimate.estimatedGrossGratuity.toFixed(2);
      estimatedTax = estimate.estimatedTax.toFixed(2);
      estimatedNetGratuity = estimate.estimatedNetGratuity.toFixed(2);
    }
  }

  return {
    monthlyBaseSalary: salaryKnown ? monthlyBaseSalary.toFixed(2) : null,
    monthlyRecurringAllowances: monthlyRecurringAllowances.toFixed(2),
    annualRecurringAllowances: annualRecurringAllowances.toFixed(2),
    oneTimeAllowances: oneTimeAllowances.toFixed(2),
    monthlyGrossCompensation: salaryKnown ? monthlyGrossCompensation.toFixed(2) : null,
    annualGrossCompensation: salaryKnown ? annualGrossCompensation.toFixed(2) : null,
    taxableAllowanceAnnualTotal: taxableAllowanceAnnualTotal.toFixed(2),
    nonTaxableAllowanceAnnualTotal: nonTaxableAllowanceAnnualTotal.toFixed(2),
    gratuityEligibleAnnualEarnings: salaryKnown ? gratuityEligibleAnnualEarnings.toFixed(2) : null,
    contractMonths,
    estimatedGrossEarnings,
    estimatedGrossGratuity,
    estimatedTax,
    estimatedNetGratuity,
  };
}
