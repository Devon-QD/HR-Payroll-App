import { userNames } from "@/src/lib/user-names";
import { isSalaried, PAY_BASIS_LABEL } from "@/src/modules/payroll/lib/pay-basis";
import { didSteps } from "@/src/lib/who-did-what";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/public";
import { getSelectableFinancialInstitutionOptions } from "@/src/modules/payroll/data/get-financial-institutions";
import { resolveStatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import { accountNumberForDisplay } from "@/src/modules/payroll/lib/bank-account-crypto";
import { toPayrollBankAccountRecords } from "@/src/modules/payroll/lib/employee-bank-account-adapter";
import {
  computeHealthSurcharge,
  toHealthConfigInput,
} from "@/src/modules/payroll/lib/health-surcharge";
import {
  countMondaysInMonth,
  projectEmployeeNisAnnual,
} from "@/src/modules/payroll/lib/contribution-weeks";
import {
  computeEmployeeNisStatutory,
  toNisClassInputs,
} from "@/src/modules/payroll/lib/nis-contribution";
import { toNisClassZRateInputs } from "@/src/modules/payroll/data/get-nis-class-z-rates";
import {
  computePayeContribution,
  toPayeConfigInput,
} from "@/src/modules/payroll/lib/paye-contribution";
import { evaluatePayrollReadiness } from "@/src/modules/payroll/lib/payroll-readiness";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { defaultMonthlyPeriodKey } from "@/src/modules/payroll/lib/pay-period";
import type {
  EmployeePayrollSetup,
  PayrollBankAccountHistoryRecord,
  PayrollBankAccountRecord,
  PayrollPayElement,
  StatutoryPreview,
} from "@/src/modules/payroll/lib/payroll-setup-types";
import {
  resolveEmployeeTaxPayeInputs,
  type EmployeeTaxProfilePayeFields,
} from "@/src/modules/payroll/lib/resolve-employee-tax-paye-inputs";
import { resolvePayrollSetupTaxYear } from "@/src/modules/payroll/lib/resolve-payroll-setup-tax-year";
import {
  limitsFromPayeConfig,
  resolveAnnualTd1,
  td1ClaimFromProfile,
  type Td1ProfileSource,
} from "@/src/modules/payroll/lib/td1-resolution";
import {
  getEmployeeOpeningYtdBatch,
  type EmployeeOpeningYtdRecord,
} from "@/src/modules/payroll/data/get-employee-opening-ytd";
import {
  getEmployeePriorEmploymentYtdsBatch,
  type EmployeePriorEmploymentYtds,
} from "@/src/modules/payroll/data/get-employee-prior-employment";
import { getSetupBankingFlags } from "@/src/modules/payroll/data/get-payroll-banking-features";
import { getWorkforceStatutoryDefaults } from "@/src/modules/payroll/data/get-workforce-statutory-defaults";
import {
  statutoryDefaultsForCategory,
  type StatutoryDefaults,
} from "@/src/modules/payroll/lib/workforce-statutory-defaults";

type EmployeeTaxProfileRow = Prisma.EmployeeTaxProfileGetPayload<object>;

function decimalOrNull(
  value: { toString(): string } | null | undefined,
): number | null {
  if (value == null) {
    return null;
  }
  const amount = Number(value.toString());
  return Number.isFinite(amount) ? amount : null;
}

function td1SourceFromRow(
  row: EmployeeTaxProfileRow | null,
  payeExempt: boolean,
): Td1ProfileSource {
  if (row == null) {
    return { payeExempt };
  }
  return {
    td1TaxMode: row.td1TaxMode,
    td1DeclarationStatus: row.td1DeclarationStatus,
    td1Submitted: row.td1Submitted,
    td1ApprovedByIrd: row.td1ApprovedByIrd,
    personalAllowance: decimalOrNull(row.personalAllowance),
    personalAllowanceEligible: row.personalAllowanceEligible,
    td1PersonalAllowanceClaimed: row.td1PersonalAllowanceClaimed,
    td1NisClaimed: row.td1NisClaimed,
    td1GroupPensionAnnual: decimalOrNull(row.td1GroupPensionAnnual),
    td1UseDeclaredTotal: row.td1UseDeclaredTotal,
    td1DeclaredTotalAnnual: decimalOrNull(row.td1DeclaredTotalAnnual),
    td1AllowableNisAnnual: decimalOrNull(row.td1AllowableNisAnnual),
    td1PensionAnnual: decimalOrNull(row.td1PensionAnnual),
    td1AnnuityAnnual: decimalOrNull(row.td1AnnuityAnnual),
    td1HomeAcquisitionAnnual: decimalOrNull(row.td1HomeAcquisitionAnnual),
    td1TertiaryEducationAnnual: decimalOrNull(row.td1TertiaryEducationAnnual),
    td1AlimonyAnnual: decimalOrNull(row.td1AlimonyAnnual),
    td1OtherQualifyingAnnual: decimalOrNull(row.td1OtherQualifyingAnnual),
    td1OtherSeparateAnnual: decimalOrNull(row.td1OtherSeparateAnnual),
    td1TaxCreditsAnnual: decimalOrNull(row.td1TaxCreditsAnnual),
    td1OtherApprovedAnnual: decimalOrNull(row.td1OtherApprovedAnnual),
    otherEmolumentIncomeStatus: row.otherEmolumentIncomeStatus,
    birDirectionPresent: row.birDirectionPresent,
    payeExempt,
  };
}

export type {
  EmployeePayrollSetup,
  PayrollBankAccountHistoryRecord,
  PayrollBankAccountRecord,
  PayrollPayElement,
  StatutoryPreview,
};

export { resolvePayrollSetupTaxYear };

function allowanceFrequencyLabel(frequency: string): string {
  return frequency
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export type EmployeePayrollSetupOptions = {
  includeStatutoryPreview?: boolean;
  includeFinancialInstitutions?: boolean;
  includePriorDocuments?: boolean;
  /**
   * Tax year for employee tax profile, prior-employment YTD, and opening YTD.
   * Payroll period calculations must pass the period’s tax year (from periodEnd).
   * Defaults to today’s calendar tax year for admin “current setup” views.
   */
  taxYear?: number;
};

export async function getEmployeePayrollSetup(
  employeeId: string,
  options?: EmployeePayrollSetupOptions,
): Promise<EmployeePayrollSetup | null> {
  const setups = await getEmployeePayrollSetups([employeeId], options);
  return setups.get(employeeId) ?? null;
}

/**
 * Batch of {@link getEmployeePayrollSetup}: a fixed number of queries for any
 * number of employees. Unknown employee ids are absent from the map.
 */
export async function getEmployeePayrollSetups(
  employeeIds: string[],
  options?: EmployeePayrollSetupOptions,
): Promise<Map<string, EmployeePayrollSetup>> {
  const includeStatutoryPreview = options?.includeStatutoryPreview !== false;
  const includeFinancialInstitutions =
    options?.includeFinancialInstitutions !== false;
  const includePriorDocuments = options?.includePriorDocuments !== false;
  const result = new Map<string, EmployeePayrollSetup>();

  if (employeeIds.length === 0) {
    return result;
  }

  // board-allowed: payroll pays Board members (PAYE only)
  const employees = await prisma.employee.findMany({
    where: {
      id: { in: employeeIds },
    },
    select: employeePayrollSetupSelect,
  });

  if (employees.length === 0) {
    return result;
  }

  const foundIds = employees.map((employee) => employee.id);
  // Period-aware callers (payslip draft/preview) must pass taxYear; never fall
  // back across years for prior YTD / TD1 when a row is missing for that year.
  const taxYear = resolvePayrollSetupTaxYear(options?.taxYear);

  const [
    historyRows,
    financialInstitutions,
    bankingFlags,
    taxProfileRows,
    priorEmploymentByEmployee,
    openingYtdByEmployee,
  ] = await Promise.all([
    prisma.employeeBankAccount.findMany({
      where: {
        employeeId: { in: foundIds },
        OR: [{ isActive: false }, { archivedAt: { not: null } }],
      },
      orderBy: [{ archivedAt: "desc" }, { updatedAt: "desc" }],
      select: bankAccountHistorySelect,
    }),
    includeFinancialInstitutions
      ? getSelectableFinancialInstitutionOptions()
      : Promise.resolve([] as Awaited<
          ReturnType<typeof getSelectableFinancialInstitutionOptions>
        >),
    getSetupBankingFlags(),
    prisma.employeeTaxProfile.findMany({
      where: {
        employeeId: { in: foundIds },
        taxYear,
      },
    }),
    getEmployeePriorEmploymentYtdsBatch(foundIds, taxYear, {
      includeDocuments: includePriorDocuments,
    }),
    getEmployeeOpeningYtdBatch(foundIds, taxYear),
  ]);

  const historyByEmployee = new Map<string, typeof historyRows>();
  for (const row of historyRows) {
    const list = historyByEmployee.get(row.employeeId) ?? [];
    if (list.length < BANK_ACCOUNT_HISTORY_LIMIT) {
      list.push(row);
    }
    historyByEmployee.set(row.employeeId, list);
  }
  const taxProfileByEmployee = new Map(
    taxProfileRows.map((row) => [row.employeeId, row]),
  );
  const statutoryBundleByPeriodEnd = new Map<
    string,
    ReturnType<typeof resolveStatutoryConfigBundle>
  >();

  const defaultsByOrganization = new Map<string, Awaited<ReturnType<typeof getWorkforceStatutoryDefaults>>>();
  for (const { organizationId } of employees) {
    if (!defaultsByOrganization.has(organizationId)) {
      defaultsByOrganization.set(organizationId, await getWorkforceStatutoryDefaults(organizationId));
    }
  }

  for (const employee of employees) {
    result.set(
      employee.id,
      await buildEmployeePayrollSetup(employee, {
        includeStatutoryPreview,
        taxYear,
        historyRows: historyByEmployee.get(employee.id) ?? [],
        financialInstitutions,
        bankingFlags,
        taxProfileRow: taxProfileByEmployee.get(employee.id) ?? null,
        priorEmploymentBundle: priorEmploymentByEmployee.get(employee.id)!,
        openingYtdRow: openingYtdByEmployee.get(employee.id) ?? null,
        categoryStatutoryDefaults: statutoryDefaultsForCategory(
          defaultsByOrganization.get(employee.organizationId)!,
          employee.workforceCategory,
        ),
        resolvePreviewStatutoryBundle: (periodEnd) => {
          const key = periodEnd.toISOString();
          let bundle = statutoryBundleByPeriodEnd.get(key);
          if (!bundle) {
            bundle = resolveStatutoryConfigBundle(periodEnd);
            statutoryBundleByPeriodEnd.set(key, bundle);
          }
          return bundle;
        },
      }),
    );
  }

  return result;
}

const BANK_ACCOUNT_HISTORY_LIMIT = 25;

const bankAccountHistorySelect = {
  employeeId: true,
  id: true,
  bankName: true,
  accountNumberLastFour: true,
  accountType: true,
  verificationStatus: true,
  dataSource: true,
  isPrimary: true,
  effectiveFrom: true,
  effectiveTo: true,
  archivedAt: true,
  changeReason: true,
} satisfies Prisma.EmployeeBankAccountSelect;

const employeePayrollSetupSelect = {
  id: true,
  organizationId: true,
  workforceCategory: true,
  employeeNumber: true,
  firstName: true,
  lastName: true,
  employmentStatus: true,
  dateOfBirth: true,
  hireDate: true,
  terminationDate: true,
  nisNumber: true,
  birNumber: true,
  department: {
    select: {
      name: true,
    },
  },
  bankAccounts: {
    where: { isActive: true, archivedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      bankName: true,
      branchName: true,
      accountNumber: true,
      accountNumberLastFour: true,
      accountHolderName: true,
      accountType: true,
      isPrimary: true,
      sortOrder: true,
      financialInstitutionId: true,
      verificationStatus: true,
      isVerified: true,
      verifiedAt: true,
      verifiedByUserId: true,
      createdByUserId: true,
      createdAt: true,
      dataSource: true,
      routingNumber: true,
      settlementMethod: true,
    },
  },
  payrollAllocations: {
    where: { isActive: true },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    select: {
      employeeBankAccountId: true,
      allocationType: true,
      fixedAmount: true,
      percentage: true,
      receivesRemainder: true,
      isActive: true,
      priority: true,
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
  payrollProfile: {
    select: {
      id: true,
      payFrequency: true,
      paymentMethod: true,
      notes: true,
      pensionOnlyIncome: true,
      exemptFromNis: true,
      exemptFromHealthSurcharge: true,
      exemptFromPaye: true,
      receivingNisRetirementBenefit: true,
      nisCategoryOverride: true,
      nisOverrideReason: true,
      nisOverrideEffectiveFrom: true,
      nisOverrideEffectiveTo: true,
      minimumWageExempt: true,
      minimumWageExemptReason: true,
      updatedAt: true,
    },
  },
  contracts: {
    where: {
      isCurrent: true,
      status: "ACTIVE",
    },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    take: 1,
    select: {
      id: true,
      jobTitle: true,
      jobDescription: {
        select: {
          title: true,
        },
      },
      baseSalary: true,
      payBasis: true,
      standardHoursPerDay: true,
      currency: true,
      startDate: true,
      endDate: true,
      terminationDate: true,
      allowances: {
        select: {
          id: true,
          amount: true,
          frequency: true,
          isTaxable: true,
          category: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.EmployeeSelect;

type EmployeePayrollSetupRow = Prisma.EmployeeGetPayload<{
  select: typeof employeePayrollSetupSelect;
}>;

async function buildEmployeePayrollSetup(
  employee: EmployeePayrollSetupRow,
  context: {
    includeStatutoryPreview: boolean;
    taxYear: number;
    historyRows: Prisma.EmployeeBankAccountGetPayload<{
      select: typeof bankAccountHistorySelect;
    }>[];
    financialInstitutions: Awaited<
      ReturnType<typeof getSelectableFinancialInstitutionOptions>
    >;
    bankingFlags: Awaited<ReturnType<typeof getSetupBankingFlags>>;
    taxProfileRow: EmployeeTaxProfileRow | null;
    priorEmploymentBundle: EmployeePriorEmploymentYtds;
    openingYtdRow: EmployeeOpeningYtdRecord | null;
    /** Workforce-category statutory default (e.g. BOARD → PAYE only). */
    categoryStatutoryDefaults: StatutoryDefaults | null;
    resolvePreviewStatutoryBundle: (
      periodEnd: Date,
    ) => ReturnType<typeof resolveStatutoryConfigBundle>;
  },
): Promise<EmployeePayrollSetup> {
  const {
    includeStatutoryPreview,
    taxYear,
    historyRows,
    financialInstitutions,
    bankingFlags,
    taxProfileRow,
    priorEmploymentBundle,
    openingYtdRow,
    categoryStatutoryDefaults,
  } = context;
  const contract = employee.contracts[0] ?? null;
  const profile = employee.payrollProfile;
  const positionTitle = resolveEmployeePositionTitle({
    jobDescriptionTitle: attachedJobDescriptionTitle({
      contractTitle: contract?.jobDescription?.title,
      assignmentTitle: employee.assignments[0]?.jobDescription?.title,
      positionTitle: employee.position?.jobDescriptions[0]?.title,
    }),
    assignmentPositionTitle: employee.assignments[0]?.position?.title,
    positionTitle: employee.position?.title,
    contractJobTitle: contract?.jobTitle,
  });
  const effectiveNis = employee.nisNumber?.trim() || null;
  const effectiveBir = employee.birNumber?.trim() || null;
  const employeeBanks = employee.bankAccounts;
  let bankAccounts: PayrollBankAccountRecord[] = [];

  if (employeeBanks.length > 0) {
    const records = toPayrollBankAccountRecords({
      accounts: employeeBanks.map((account) => ({
        id: account.id,
        bankName: account.bankName,
        branchName: account.branchName,
        accountNumber: accountNumberForDisplay(
          account.accountNumber,
          account.accountNumberLastFour,
        ),
        accountNumberLastFour: account.accountNumberLastFour,
        accountHolderName: account.accountHolderName,
        accountType: account.accountType,
        isPrimary: account.isPrimary,
        sortOrder: account.sortOrder,
        financialInstitutionId: account.financialInstitutionId,
      })),
      allocations: employee.payrollAllocations.map((row) => ({
        employeeBankAccountId: row.employeeBankAccountId,
        allocationType: row.allocationType,
        fixedAmount: row.fixedAmount?.toString() ?? null,
        percentage: row.percentage?.toString() ?? null,
        receivesRemainder: row.receivesRemainder,
        isActive: row.isActive,
        priority: row.priority,
      })),
    });
    const allocByAccountId = new Map(
      employee.payrollAllocations
        .filter((row) => row.isActive)
        .map((row) => [row.employeeBankAccountId, row]),
    );
    const bankNames = await userNames(employeeBanks.flatMap((row) => [row.createdByUserId, row.verifiedByUserId]));
    bankAccounts = records.map((account) => {
      const alloc = allocByAccountId.get(account.id);
      const source = employeeBanks.find((row) => row.id === account.id);
      return {
        ...account,
        percentage:
          alloc?.allocationType === "PERCENTAGE" && alloc.percentage != null
            ? alloc.percentage.toString()
            : null,
        verificationStatus: source?.verificationStatus ?? null,
        isVerified: source?.isVerified ?? false,
        verifiedAt: source?.verifiedAt?.toISOString() ?? null,
        people: didSteps(bankNames, [
          { action: "Entered", userId: source?.createdByUserId, at: source?.createdAt },
          { action: "Verified", userId: source?.verifiedByUserId, at: source?.verifiedAt },
        ]),
        dataSource: source?.dataSource ?? null,
        routingNumber: source?.routingNumber ?? null,
        settlementMethod: source?.settlementMethod ?? "ACH",
      };
    });
  }

  const bankAccountHistory = historyRows.map((row) => ({
    id: row.id,
    bankName: row.bankName,
    accountNumberMasked: row.accountNumberLastFour
      ? `••••${row.accountNumberLastFour}`
      : "••••",
    accountType: row.accountType,
    verificationStatus: row.verificationStatus,
    dataSource: row.dataSource,
    isPrimary: row.isPrimary,
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveTo: row.effectiveTo?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    changeReason: row.changeReason,
  }));

  const {
    bankingEnabled,
    splitDepositEnabled,
    multipleAccountsEnabled,
    percentageAllocationEnabled,
    postNetSplitEnabled,
  } = bankingFlags;

  const taxProfileFields: EmployeeTaxProfilePayeFields | null = taxProfileRow
    ? {
        taxCalculationMethod: taxProfileRow.taxCalculationMethod,
        taxProfileStatus: taxProfileRow.taxProfileStatus,
        personalAllowance:
          taxProfileRow.personalAllowance != null
            ? Number(taxProfileRow.personalAllowance.toString())
            : null,
        personalAllowanceSource: taxProfileRow.personalAllowanceSource,
        td1OtherApprovedAnnual:
          taxProfileRow.td1OtherApprovedAnnual != null
            ? Number(taxProfileRow.td1OtherApprovedAnnual.toString())
            : null,
        cumulativeCalculationEnabled:
          taxProfileRow.cumulativeCalculationEnabled,
        previousEmploymentStatus: taxProfileRow.previousEmploymentStatus,
        previousEmploymentDeclared: taxProfileRow.previousEmploymentDeclared,
        previousEmploymentVerified: taxProfileRow.previousEmploymentVerified,
        otherEmolumentIncomeStatus: taxProfileRow.otherEmolumentIncomeStatus,
        birDirectionPresent: taxProfileRow.birDirectionPresent,
        birDirectionReference: taxProfileRow.birDirectionReference,
      }
    : null;

  const resolvedTax = resolveEmployeeTaxPayeInputs({
    taxYear,
    taxProfile: taxProfileFields,
    priorEmployment: priorEmploymentBundle.totals,
  });

  const payElements: PayrollPayElement[] = [];
  let monthlyTaxableEarnings = 0;

  if (contract) {
    if (contract.baseSalary) {
      const salaried = isSalaried(contract.payBasis);
      // A daily or hourly rate is not a month's pay, so it adds nothing to
      // the monthly estimate (Pay engine step 5).
      if (salaried) monthlyTaxableEarnings += Number(contract.baseSalary.toString());

      payElements.push({
        label: `${salaried ? "Base salary" : PAY_BASIS_LABEL[contract.payBasis]} — ${positionTitle ?? contract.jobTitle}`,
        amount: contract.baseSalary.toString(),
        currency: contract.currency,
        frequency: salaried ? "Monthly" : contract.payBasis === "DAILY" ? "Per day" : "Per hour",
        source: "CONTRACT_SALARY",
        isTaxable: true,
        contractAllowanceId: null,
      });
    }

    for (const allowance of contract.allowances) {
      const amount = Number(allowance.amount.toString());
      if (allowance.isTaxable) {
        monthlyTaxableEarnings += amount;
      }

      payElements.push({
        label: allowance.category.name,
        amount: allowance.amount.toString(),
        currency: contract.currency,
        frequency: allowanceFrequencyLabel(allowance.frequency),
        source: "CONTRACT_ALLOWANCE",
        isTaxable: allowance.isTaxable,
        contractAllowanceId: allowance.id,
      });
    }
  }

  monthlyTaxableEarnings = roundToCents(monthlyTaxableEarnings);

  const readiness = evaluatePayrollReadiness({
    hasCurrentContract: contract != null,
    baseSalary: contract?.baseSalary ? Number(contract.baseSalary.toString()) : null,
    payBasis: contract?.payBasis ?? null,
    nisNumber: effectiveNis,
    birNumber: effectiveBir,
    paymentMethod: profile?.paymentMethod ?? "BANK_TRANSFER",
    bankAccounts: bankAccounts.map((account) => ({
      bankName: account.bankName,
      accountNumber: account.accountNumber,
      accountHolderName: account.accountName,
      accountType: account.accountType ?? null,
      routingNumber: account.routingNumber ?? null,
      amount: account.amount != null ? Number(account.amount) : null,
      isPrimary: account.isPrimary,
      settlementMethod: account.settlementMethod ?? "ACH",
    })),
    exemptFromNis: profile?.exemptFromNis ?? false,
    exemptFromPaye: profile?.exemptFromPaye ?? false,
    exemptFromHealthSurcharge: profile?.exemptFromHealthSurcharge ?? false,
    workforceCategory: employee.workforceCategory,
    categoryStatutoryDefaults,
    hasProfile: profile != null,
  });

  let statutoryPreview: StatutoryPreview | null = null;

  if (includeStatutoryPreview && contract && isSalaried(contract.payBasis) && monthlyTaxableEarnings > 0) {
    const previewPeriodKey = defaultMonthlyPeriodKey();
    const [previewYear, previewMonth] = previewPeriodKey.split("-").map(Number);
    const contributionWeeks = countMondaysInMonth(previewYear, previewMonth);
    const periodEnd = new Date(
      Date.UTC(previewYear, previewMonth, 0, 0, 0, 0, 0),
    );
    const statutoryBundle =
      await context.resolvePreviewStatutoryBundle(periodEnd);

    const exemptFromNis = profile?.exemptFromNis ?? false;
    const exemptFromPaye = profile?.exemptFromPaye ?? false;
    const exemptFromHealthSurcharge =
      profile?.exemptFromHealthSurcharge ?? false;
    const payeConfig = statutoryBundle.paye;
    const healthConfig = statutoryBundle.health;

    const nis =
      !exemptFromNis && statutoryBundle.nisClasses.length > 0
        ? computeEmployeeNisStatutory({
            monthlySalary: monthlyTaxableEarnings,
            classes: toNisClassInputs(statutoryBundle.nisClasses),
            classZRates: toNisClassZRateInputs(statutoryBundle.classZRates),
            weeksInPeriod: contributionWeeks,
            dateOfBirth: employee.dateOfBirth,
            asOf: periodEnd,
            exemptFromNis,
            receivingNisRetirementBenefit:
              profile?.receivingNisRetirementBenefit ?? false,
            categoryOverride: profile?.nisCategoryOverride ?? null,
            overrideEffectiveFrom: profile?.nisOverrideEffectiveFrom,
            overrideEffectiveTo: profile?.nisOverrideEffectiveTo,
            eligibilityConfig: statutoryBundle.nisEligibility,
          })
        : null;

    const payeConfigInput =
      payeConfig != null ? toPayeConfigInput(payeConfig) : null;
    const projectedNis = projectEmployeeNisAnnual({
      taxYear: previewYear,
      periodEnd,
      employmentStart: employee.hireDate,
      employmentEnd: employee.terminationDate,
      periodNisEmployee:
        nis && nis.category === "NORMAL" && !nis.belowMinimum
          ? nis.employeeMonthly
          : 0,
      employeeWeeklyRemaining:
        nis && nis.category === "NORMAL" && !nis.belowMinimum
          ? nis.employeeWeekly
          : 0,
    });
    const td1 =
      payeConfigInput != null
        ? resolveAnnualTd1({
            claim: {
              ...td1ClaimFromProfile(
                td1SourceFromRow(taxProfileRow, exemptFromPaye),
              ),
              payeExempt: exemptFromPaye,
              projectedEmployeeNisAnnual: projectedNis.annualEmployeeNis,
            },
            limits: limitsFromPayeConfig(payeConfigInput),
          })
        : undefined;
    const paye =
      !exemptFromPaye && payeConfigInput != null
        ? computePayeContribution({
            monthlyTaxableEarnings,
            config: payeConfigInput,
            employeeNisWeekly: nis?.employeeWeekly ?? 0,
            td1,
          })
        : null;

    const health =
      healthConfig != null
        ? computeHealthSurcharge({
            config: toHealthConfigInput(healthConfig),
            monthlyEarnings: monthlyTaxableEarnings,
            dateOfBirth: employee.dateOfBirth,
            pensionOnlyIncome: profile?.pensionOnlyIncome ?? false,
            exemptFromHealthSurcharge,
            weeksInPeriod: contributionWeeks,
          })
        : null;

    statutoryPreview = {
      monthlyTaxableEarnings,
      nis,
      paye,
      health,
      notes: [
        "Taxable contract allowances (isTaxable) are included in NIS/PAYE/Health taxable pay; non-taxable allowances remain in gross only.",
        "Overtime, bonuses, and commissions are deferred from this preview.",
        `NIS and Health Surcharge use ${contributionWeeks} Monday contribution week${contributionWeeks === 1 ? "" : "s"} in ${previewPeriodKey} (Trinidad calendar month).`,
        ...resolvedTax.calcNotes,
        ...(exemptFromNis
          ? ["NIS exempt (employee opt-out) — no contribution estimated."]
          : []),
        ...(exemptFromPaye
          ? ["PAYE exempt (employee opt-out) — no income tax estimated."]
          : []),
        ...(!employee.dateOfBirth && !exemptFromNis
          ? [
              "Date of birth is not set on the employee record — NIS age rules default to normal contributions.",
            ]
          : []),
        ...(!employee.dateOfBirth && !exemptFromHealthSurcharge
          ? [
              "Date of birth is not set on the employee record — Health Surcharge age exemptions cannot be applied.",
            ]
          : []),
      ],
    };
  }

  const displayTd1 =
    taxProfileRow != null || resolvedTax.td1OtherApprovedAnnual > 0
      ? resolvedTax.td1OtherApprovedAnnual.toFixed(2)
      : null;

  return {
    employee: {
      id: employee.id,
      organizationId: employee.organizationId,
      employeeNumber: employee.employeeNumber,
      displayName: `${employee.firstName} ${employee.lastName}`,
      employmentStatus: employee.employmentStatus,
      dateOfBirth: employee.dateOfBirth
        ? employee.dateOfBirth.toISOString().slice(0, 10)
        : null,
      hireDate: employee.hireDate
        ? employee.hireDate.toISOString().slice(0, 10)
        : null,
      terminationDate: employee.terminationDate
        ? employee.terminationDate.toISOString().slice(0, 10)
        : null,
      departmentName: employee.department?.name ?? null,
      jobTitle: resolveEmployeePositionTitle({
        jobDescriptionTitle: attachedJobDescriptionTitle({
          contractTitle: employee.contracts[0]?.jobDescription?.title,
          assignmentTitle: employee.assignments[0]?.jobDescription?.title,
          positionTitle: employee.position?.jobDescriptions[0]?.title,
        }),
        assignmentPositionTitle: employee.assignments[0]?.position?.title,
        positionTitle: employee.position?.title,
        contractJobTitle: employee.contracts[0]?.jobTitle,
      }),
      nisNumber: employee.nisNumber,
      birNumber: employee.birNumber,
    },
    profile: profile
      ? {
          id: profile.id,
          payFrequency: profile.payFrequency,
          paymentMethod: profile.paymentMethod,
          notes: profile.notes,
          pensionOnlyIncome: profile.pensionOnlyIncome,
          exemptFromNis: profile.exemptFromNis,
          exemptFromHealthSurcharge: profile.exemptFromHealthSurcharge,
          exemptFromPaye: profile.exemptFromPaye,
          receivingNisRetirementBenefit: profile.receivingNisRetirementBenefit,
          nisCategoryOverride: profile.nisCategoryOverride,
          nisOverrideReason: profile.nisOverrideReason,
          minimumWageExempt: profile.minimumWageExempt,
          minimumWageExemptReason: profile.minimumWageExemptReason,
          nisOverrideEffectiveFrom: profile.nisOverrideEffectiveFrom
            ? profile.nisOverrideEffectiveFrom.toISOString().slice(0, 10)
            : null,
          nisOverrideEffectiveTo: profile.nisOverrideEffectiveTo
            ? profile.nisOverrideEffectiveTo.toISOString().slice(0, 10)
            : null,
          updatedAt: profile.updatedAt.toISOString(),
        }
      : null,
    /** Pre-fill for a NEW profile only (workforce-category default). */
    newProfileStatutoryDefaults: profile ? null : categoryStatutoryDefaults,
    workforceCategory: employee.workforceCategory,
    statutoryNumbers: {
      nisNumber: effectiveNis,
      birNumber: effectiveBir,
      fromEmployee: Boolean(
        employee.nisNumber?.trim() || employee.birNumber?.trim(),
      ),
    },
    bankAccounts,
    bankAccountHistory,
    financialInstitutions,
    bankingFlags: {
      bankingEnabled,
      splitDepositEnabled,
      multipleAccountsEnabled,
      percentageAllocationEnabled,
      postNetSplitEnabled,
    },
    currentContract: contract
      ? {
          id: contract.id,
          positionTitle: positionTitle ?? contract.jobTitle,
          baseSalary: contract.baseSalary?.toString() ?? null,
          currency: contract.currency,
          startDate: contract.startDate.toISOString().slice(0, 10),
          endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
          terminationDate:
            contract.terminationDate?.toISOString().slice(0, 10) ?? null,
        }
      : null,
    payElements,
    readiness,
    statutoryPreview,
    taxProfile: {
      id: taxProfileRow?.id ?? null,
      taxYear,
      taxCalculationMethod: resolvedTax.taxCalculationMethod,
      taxProfileStatus: resolvedTax.taxProfileStatus,
      personalAllowance:
        taxProfileRow?.personalAllowance?.toString() ??
        (resolvedTax.personalAllowanceOverride != null
          ? resolvedTax.personalAllowanceOverride.toFixed(2)
          : null),
      personalAllowanceSource: resolvedTax.personalAllowanceSource,
      td1Submitted: taxProfileRow?.td1Submitted ?? false,
      td1EffectiveDate: taxProfileRow?.td1EffectiveDate
        ? taxProfileRow.td1EffectiveDate.toISOString().slice(0, 10)
        : null,
      td1ApprovedByIrd: taxProfileRow?.td1ApprovedByIrd ?? false,
      td1ApprovalReference: taxProfileRow?.td1ApprovalReference ?? null,
      td1OtherApprovedAnnual: displayTd1,
      cumulativeCalculationEnabled: resolvedTax.cumulativeCalculationEnabled,
      previousEmploymentStatus:
        taxProfileRow?.previousEmploymentStatus ??
        resolvedTax.previousEmploymentStatus,
      previousEmploymentDeclared: resolvedTax.previousEmploymentDeclared,
      previousEmploymentVerified: resolvedTax.previousEmploymentVerified,
      previousEmploymentSource: taxProfileRow?.previousEmploymentSource ?? null,
      otherEmolumentIncomeStatus:
        taxProfileRow?.otherEmolumentIncomeStatus ??
        resolvedTax.otherEmolumentIncomeStatus,
      birDirectionPresent:
        taxProfileRow?.birDirectionPresent ?? resolvedTax.birDirectionPresent,
      birDirectionReference:
        taxProfileRow?.birDirectionReference ??
        resolvedTax.birDirectionReference,
      notes: taxProfileRow?.notes ?? null,
      source: resolvedTax.source,
      td1Source: td1SourceFromRow(
        taxProfileRow,
        profile?.exemptFromPaye ?? false,
      ),
      td1DeclarationDate: taxProfileRow?.td1DeclarationDate
        ? taxProfileRow.td1DeclarationDate.toISOString().slice(0, 10)
        : null,
      td1ReviewDueDate: taxProfileRow?.td1ReviewDueDate
        ? taxProfileRow.td1ReviewDueDate.toISOString().slice(0, 10)
        : null,
    },
    priorEmployment: {
      taxYear: priorEmploymentBundle.taxYear,
      records: priorEmploymentBundle.records.map((row) => ({
        id: row.id,
        taxYear: row.taxYear,
        employerName: row.employerName,
        employerBirNumber: row.employerBirNumber,
        employmentStartDate: row.employmentStartDate,
        employmentEndDate: row.employmentEndDate,
        asOfDate: row.asOfDate,
        taxableIncomeEntryMode: row.taxableIncomeEntryMode,
        grossEarningsYtd: row.grossEarningsYtd,
        nonTaxableAllowancesYtd: row.nonTaxableAllowancesYtd,
        taxableIncomeYtd: row.taxableIncomeYtd,
        payeDeductedYtd: row.payeDeductedYtd,
        nisEmployeeYtd: row.nisEmployeeYtd,
        nisEmployerYtd: row.nisEmployerYtd,
        healthSurchargeYtd: row.healthSurchargeYtd,
        otherApprovedDeductionsYtd: row.otherApprovedDeductionsYtd,
        verified: row.verified,
        notes: row.notes,
        documents: row.documents,
      })),
      totals: {
        taxableIncomeYtd: priorEmploymentBundle.totals.taxableIncomeYtd,
        payeDeductedYtd: priorEmploymentBundle.totals.payeDeductedYtd,
        nisEmployeeYtd: priorEmploymentBundle.totals.nisEmployeeYtd,
        healthSurchargeYtd: priorEmploymentBundle.totals.healthSurchargeYtd,
        otherApprovedDeductionsYtd:
          priorEmploymentBundle.totals.otherApprovedDeductionsYtd,
        recordCount: priorEmploymentBundle.totals.recordCount,
        verifiedCount: priorEmploymentBundle.totals.verifiedCount,
        allVerified: priorEmploymentBundle.totals.allVerified,
      },
      verifiedTotals: {
        taxableIncomeYtd: priorEmploymentBundle.verifiedTotals.taxableIncomeYtd,
        payeDeductedYtd: priorEmploymentBundle.verifiedTotals.payeDeductedYtd,
        nisEmployeeYtd: priorEmploymentBundle.verifiedTotals.nisEmployeeYtd,
        healthSurchargeYtd:
          priorEmploymentBundle.verifiedTotals.healthSurchargeYtd,
        otherApprovedDeductionsYtd:
          priorEmploymentBundle.verifiedTotals.otherApprovedDeductionsYtd,
        recordCount: priorEmploymentBundle.verifiedTotals.recordCount,
        verifiedCount: priorEmploymentBundle.verifiedTotals.verifiedCount,
        allVerified: priorEmploymentBundle.verifiedTotals.allVerified,
      },
    },
    openingYtd: {
      id: openingYtdRow?.id ?? null,
      taxYear,
      asOfDate: openingYtdRow?.asOfDate ?? null,
      taxableIncomeYtd: openingYtdRow?.taxableIncomeYtd ?? "",
      payeDeductedYtd: openingYtdRow?.payeDeductedYtd ?? "",
      nisEmployeeYtd: openingYtdRow?.nisEmployeeYtd ?? null,
      healthSurchargeYtd: openingYtdRow?.healthSurchargeYtd ?? null,
      verified: openingYtdRow?.verified ?? false,
      notes: openingYtdRow?.notes ?? null,
    },
  };
}
