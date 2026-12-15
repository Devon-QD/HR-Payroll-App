import {
  EmploymentStatus,
  WorkforceCategory,
  type Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  getOrgEmployeeFileCompleteness,
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/public";
import { resolveBankAccountsForReadiness } from "@/src/modules/payroll/lib/employee-bank-account-adapter";
import { PAY_RUN_PAYEE_GROUP_OPTIONS } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { evaluatePayrollReadiness } from "@/src/modules/payroll/lib/payroll-readiness";
import type {
  PayrollReadinessData,
  PayrollReadinessRow,
} from "@/src/modules/payroll/lib/payroll-readiness-types";
import { getWorkforceStatutoryDefaults } from "@/src/modules/payroll/data/get-workforce-statutory-defaults";
import { statutoryDefaultsForCategory } from "@/src/modules/payroll/lib/workforce-statutory-defaults";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";
import {
  payeConfigTaxYearWarning,
  TAX_PROFILE_ON_FILE_STATUSES,
  taxYearProfileWarnings,
  type TaxYearProfileState,
} from "@/src/modules/payroll/lib/tax-year-readiness";

export type { PayrollReadinessData, PayrollReadinessRow };

const EMPTY_READINESS: PayrollReadinessData = {
  rows: [],
  readyCount: 0,
  notReadyCount: 0,
  groupCounts: [],
  taxYear: null,
  taxYearWarnings: [],
};

function dateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Default as-of for tax-year checks on the readiness directory: the latest
 * OPEN pay period end when it is after today (e.g. a January period created in
 * December), otherwise today.
 */
async function defaultTaxYearAsOf(organizationId: string): Promise<string> {
  const today = toStatutoryAsOfKey(new Date());
  const latestOpen = await prisma.payrollPeriod.findFirst({
    where: { organizationId, status: "OPEN" },
    orderBy: { periodEnd: "desc" },
    select: { periodEnd: true },
  });
  const openEnd = latestOpen ? dateKey(latestOpen.periodEnd) : null;
  return openEnd && openEnd > today ? openEnd : today;
}

/** Period-level PAYE-config check for a tax year (informational). */
export async function getPayeConfigTaxYearWarnings(
  asOf: Date | string,
): Promise<string[]> {
  const asOfKey = toStatutoryAsOfKey(asOf);
  const versions = await prisma.payeTaxConfig.findMany({
    select: { effectiveFrom: true, effectiveTo: true, isActive: true },
  });
  const warning = payeConfigTaxYearWarning({
    taxYear: taxYearFromAsOfKey(asOfKey),
    asOf: asOfKey,
    versions: versions.map((version) => ({
      effectiveFrom: dateKey(version.effectiveFrom),
      effectiveTo: version.effectiveTo ? dateKey(version.effectiveTo) : null,
      isActive: version.isActive,
    })),
  });
  return warning ? [warning] : [];
}

export async function getPayrollReadiness(options?: {
  /** Soft file-completeness warnings. Default true for directory; skip for batch/calc. */
  includeFileCompleteness?: boolean;
  /** When set, only evaluate these employees (pay-run soft warnings). */
  employeeIds?: string[];
  /** Limit to one or more workforce categories (pay-run payee groups). */
  workforceCategories?: string[];
  /**
   * Pay period end used for tax-year checks (tax profile / TD1, PAYE config).
   * Defaults to the latest open period end or today; `false` skips them.
   */
  taxYearAsOf?: Date | string | false;
}): Promise<PayrollReadinessData> {
  const includeFileCompleteness = options?.includeFileCompleteness !== false;
  const organizationId = await getSessionOrganizationId();

  if (!organizationId) {
    return EMPTY_READINESS;
  }

  if (options?.employeeIds && options.employeeIds.length === 0) {
    return EMPTY_READINESS;
  }

  if (
    options?.workforceCategories &&
    options.workforceCategories.length === 0
  ) {
    return EMPTY_READINESS;
  }

  const statutoryDefaults = await getWorkforceStatutoryDefaults(organizationId);

  const taxYearAsOf =
    options?.taxYearAsOf === false
      ? null
      : options?.taxYearAsOf != null
        ? toStatutoryAsOfKey(options.taxYearAsOf)
        : await defaultTaxYearAsOf(organizationId);
  const taxYear = taxYearAsOf ? taxYearFromAsOfKey(taxYearAsOf) : null;

  const activePayeeWhere = {
    organizationId,
    isArchived: false,
    employmentStatus: {
      in: [EmploymentStatus.ACTIVE, EmploymentStatus.ON_LEAVE],
    },
    // Somebody said this payroll doesn't pay them, so nothing expects them.
    NOT: { payrollStanding: { is: { paidHere: false } } },
  } satisfies Prisma.EmployeeWhereInput;

  const [employees, categoryGroups] = await Promise.all([
    // board-allowed: payroll pays Board members (PAYE only)
    prisma.employee.findMany({
      where: {
        ...activePayeeWhere,
        ...(options?.employeeIds ? { id: { in: options.employeeIds } } : {}),
        ...(options?.workforceCategories
          ? {
              workforceCategory: {
                in: options.workforceCategories as WorkforceCategory[],
              },
            }
          : {}),
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        workforceCategory: true,
        nisNumber: true,
        birNumber: true,
        departmentId: true,
        department: {
          select: {
            name: true,
          },
        },
        bankAccounts: {
          where: { isActive: true, archivedAt: null },
          orderBy: [{ sortOrder: "asc" }],
          select: {
            id: true,
            bankName: true,
            branchName: true,
            // Presence check only — avoid loading encrypted full numbers.
            accountNumberLastFour: true,
            accountHolderName: true,
            accountType: true,
            routingNumber: true,
            settlementMethod: true,
            isPrimary: true,
            sortOrder: true,
            financialInstitutionId: true,
            financialInstitution: {
              select: {
                supportsAchCredits: true,
              },
            },
          },
        },
        payrollAllocations: {
          where: { isActive: true },
          orderBy: [{ priority: "asc" }],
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
        payrollProfile: {
          select: {
            payFrequency: true,
            paymentMethod: true,
            exemptFromNis: true,
            exemptFromPaye: true,
            exemptFromHealthSurcharge: true,
          },
        },
        contracts: {
          where: {
            isCurrent: true,
            status: "ACTIVE",
          },
          take: 1,
          select: {
            baseSalary: true,
            payBasis: true,
          },
        },
        // Tax-year checks skipped (taxYear null) → match nothing.
        taxProfiles: {
          where: {
            taxYear: taxYear ?? -1,
            taxProfileStatus: { in: [...TAX_PROFILE_ON_FILE_STATUSES] },
          },
          take: 1,
          select: { td1Submitted: true },
        },
      },
    }),
    options?.employeeIds
      ? Promise.resolve(
          [] as Array<{
            workforceCategory:
              | "EMPLOYEE"
              | "BOARD"
              | "AGENT"
              | "CONTRACTOR";
            _count: { _all: number };
          }>,
        )
      // board-allowed: payroll pays Board members (PAYE only)
      : prisma.employee.groupBy({
          by: ["workforceCategory"],
          where: activePayeeWhere,
          _count: { _all: true },
        }),
  ]);

  const countByCategory = new Map(
    categoryGroups.map((row) => [row.workforceCategory, row._count._all]),
  );

  const groupCounts = PAY_RUN_PAYEE_GROUP_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
    count: countByCategory.get(option.value) ?? 0,
  }));

  const fileCompleteness = includeFileCompleteness
    ? await getOrgEmployeeFileCompleteness({
        mode: "summary",
        employees: employees
          .filter((employee) => employee.workforceCategory === "EMPLOYEE")
          .map((employee) => ({
            id: employee.id,
            employeeNumber: employee.employeeNumber,
            firstName: employee.firstName,
            lastName: employee.lastName,
            departmentId: employee.departmentId,
            departmentName: employee.department?.name ?? null,
          })),
      })
    : [];

  const completenessByEmployee = new Map(
    fileCompleteness.map((row) => [row.employeeId, row.completeness]),
  );

  const rows: PayrollReadinessRow[] = employees.map((employee) => {
    const contract = employee.contracts[0] ?? null;
    const profile = employee.payrollProfile;

    const bankAccounts = resolveBankAccountsForReadiness({
      employeeAccounts: employee.bankAccounts.map((account) => ({
        id: account.id,
        bankName: account.bankName,
        branchName: account.branchName,
        accountNumber:
          account.accountNumberLastFour &&
          account.accountNumberLastFour.length > 0
            ? `****${account.accountNumberLastFour}`
            : "****",
        accountNumberLastFour: account.accountNumberLastFour,
        accountHolderName: account.accountHolderName,
        accountType: account.accountType,
        routingNumber: account.routingNumber,
        settlementMethod: account.settlementMethod,
        supportsAchCredits:
          account.financialInstitution?.supportsAchCredits ?? null,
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

    const readiness = evaluatePayrollReadiness({
      hasCurrentContract: contract != null,
      baseSalary: contract?.baseSalary ? Number(contract.baseSalary.toString()) : null,
      payBasis: contract?.payBasis ?? null,
      nisNumber: employee.nisNumber?.trim() || null,
      birNumber: employee.birNumber?.trim() || null,
      paymentMethod: profile?.paymentMethod ?? "BANK_TRANSFER",
      bankAccounts,
      exemptFromNis: profile?.exemptFromNis ?? false,
      exemptFromPaye: profile?.exemptFromPaye ?? false,
      exemptFromHealthSurcharge: profile?.exemptFromHealthSurcharge ?? false,
      workforceCategory: employee.workforceCategory,
      categoryStatutoryDefaults: statutoryDefaultsForCategory(
        statutoryDefaults,
        employee.workforceCategory,
      ),
      hasProfile: profile != null,
    });

    const blockingIssues = profile
      ? readiness.blockingIssues
      : ["Payroll profile not set up.", ...readiness.blockingIssues];

    const softWarnings: string[] = [...(readiness.softWarnings ?? [])];
    if (taxYear != null) {
      const taxProfile = employee.taxProfiles[0];
      const profileState: TaxYearProfileState | null = taxProfile
        ? { hasProfile: true, td1Submitted: taxProfile.td1Submitted }
        : null;
      softWarnings.push(
        ...taxYearProfileWarnings({
          taxYear,
          workforceCategory: employee.workforceCategory,
          exemptFromPaye: profile?.exemptFromPaye ?? false,
          profile: profileState,
        }),
      );
    }
    const file = completenessByEmployee.get(employee.id);
    if (file && !file.isComplete) {
      softWarnings.push(
        `Employee file incomplete (${file.completeCount} of ${file.totalCount}).`,
      );
    }

    return {
      employeeId: employee.id,
      employeeNumber: employee.employeeNumber,
      displayName: `${employee.firstName} ${employee.lastName}`,
      workforceCategory: employee.workforceCategory,
      workforceCategoryLabel: workforceCategoryBadgeLabel(
        employee.workforceCategory,
      ),
      departmentName: employee.department?.name ?? null,
      payFrequency: profile?.payFrequency ?? null,
      paymentMethod: profile?.paymentMethod ?? null,
      hasProfile: profile != null,
      isReady: profile != null && readiness.isReady,
      blockingIssues,
      softWarnings,
    };
  });

  return {
    rows,
    readyCount: rows.filter((row) => row.isReady).length,
    notReadyCount: rows.filter((row) => !row.isReady).length,
    groupCounts,
    taxYear,
    taxYearWarnings: taxYearAsOf
      ? await getPayeConfigTaxYearWarnings(taxYearAsOf)
      : [],
  };
}
