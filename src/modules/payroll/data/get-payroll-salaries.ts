import { prisma } from "@/lib/prisma";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { isSalaried } from "@/src/modules/payroll/lib/pay-basis";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  attachedJobDescriptionTitle,
  currentActiveJobDescriptionTitleSelect,
  resolveEmployeePositionTitle,
} from "@/src/modules/hr/public";
import {
  workforceCategoryBadgeLabel,
} from "@/src/modules/hr/lib/workforce-category";
import { resolveBankAccountsForReadiness } from "@/src/modules/payroll/lib/employee-bank-account-adapter";
import { evaluatePayrollReadiness } from "@/src/modules/payroll/lib/payroll-readiness";
import {
  resolveContractAllowanceTreatment,
  storedTreatmentFromFields,
  taxableSplitAmount,
} from "@/src/modules/payroll/lib/allowance-classification";
import { addCents, fromCents, toCents } from "@/src/modules/payroll/lib/money";
import { resolveContractPaySegments, toSalarySteps } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { prorateContractSegment } from "@/src/modules/payroll/lib/payslip-contract-periods";
import {
  PAY_RUN_PAYEE_GROUP_OPTIONS,
  parsePayRunPayeeGroup,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import type {
  PayrollSalariesData,
  PayrollSalariesFilters,
  PayrollSalaryRow,
} from "@/src/modules/payroll/lib/payroll-salaries-types";

export type { PayrollSalariesData, PayrollSalariesFilters, PayrollSalaryRow };

/**
 * Roster of active payees with standing current-contract rates plus an
 * estimate for the current calendar month from contract segments (gaps unpaid).
 * Master pay view only — not posted payroll history.
 */
export async function getPayrollSalaries(
  filters: PayrollSalariesFilters = {},
): Promise<PayrollSalariesData> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return {
      rows: [],
      totalCount: 0,
      groupCounts: [],
      coveragePeriodLabel: "",
    };
  }

  const query = filters.query?.trim();
  const payeeGroup = parsePayRunPayeeGroup(filters.payeeGroup);

  const activePayeeWhere = {
    organizationId,
    isArchived: false,
    employmentStatus: {
      in: ["ACTIVE", "ON_LEAVE"] as Array<"ACTIVE" | "ON_LEAVE">,
    },
  };

  const [employees, categoryGroups] = await Promise.all([
    // board-allowed: payroll pays Board members (PAYE only)
    prisma.employee.findMany({
      where: {
        ...activePayeeWhere,
        ...(payeeGroup ? { workforceCategory: payeeGroup } : {}),
        ...(query
          ? {
              OR: [
                {
                  employeeNumber: {
                    contains: query,
                    mode: "insensitive",
                  },
                },
                {
                  firstName: {
                    contains: query,
                    mode: "insensitive",
                  },
                },
                {
                  lastName: {
                    contains: query,
                    mode: "insensitive",
                  },
                },
                {
                  preferredName: {
                    contains: query,
                    mode: "insensitive",
                  },
                },
              ],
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
        bankAccounts: {
          where: { isActive: true, archivedAt: null },
          orderBy: [{ sortOrder: "asc" }],
          select: {
            id: true,
            bankName: true,
            branchName: true,
            accountNumber: true,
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
          },
        },
      },
    }),
    // board-allowed: payroll pays Board members (PAYE only)
    prisma.employee.groupBy({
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

  const asOf = new Date();
  const periodStart = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), 1, 12),
  );
  const periodEnd = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 0, 12),
  );
  const rules = payRulesOn((await getPayRules(organizationId)).versions, periodEnd.toISOString().slice(0, 10));
  const coveragePeriodLabel = periodStart.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const employeeIds = employees.map((employee) => employee.id);
  const periodContracts =
    employeeIds.length === 0
      ? []
      : await prisma.employmentContract.findMany({
          where: {
            employeeId: { in: employeeIds },
            status: {
              in: ["ACTIVE", "SUPERSEDED", "EXPIRED", "TERMINATED"],
            },
            startDate: { lte: periodEnd },
            AND: [
              {
                OR: [
                  { endDate: null },
                  { endDate: { gte: periodStart } },
                  { terminationDate: { gte: periodStart } },
                ],
              },
            ],
          },
          orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            employeeId: true,
            contractNumber: true,
            isCurrent: true,
            status: true,
            startDate: true,
            endDate: true,
            terminationDate: true,
            baseSalary: true,
            payBasis: true,
            salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
            jobTitle: true,
            currency: true,
            jobDescription: { select: { title: true } },
            allowances: {
              select: {
                amount: true,
                frequency: true,
                isTaxable: true,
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
          },
        });

  const contractsByEmployee = new Map<string, typeof periodContracts>();
  for (const contract of periodContracts) {
    const list = contractsByEmployee.get(contract.employeeId) ?? [];
    list.push(contract);
    contractsByEmployee.set(contract.employeeId, list);
  }

  const rows: PayrollSalaryRow[] = employees.map((employee) => {
    const contracts = contractsByEmployee.get(employee.id) ?? [];
    const currentContract =
      contracts.find(
        (contract) => contract.isCurrent && contract.status === "ACTIVE",
      ) ?? null;
    const profile = employee.payrollProfile;

    const coverage = resolveContractPaySegments({
      partMonth: rules.partMonth,
      periodStart,
      periodEnd,
      contracts: contracts.map((contract) => ({
        id: contract.id,
        contractNumber: contract.contractNumber,
        isCurrent: contract.isCurrent,
        status: contract.status,
        startDate: contract.startDate,
        endDate: contract.endDate,
        terminationDate: contract.terminationDate,
        baseSalary: contract.baseSalary == null ? null : Number(contract.baseSalary.toString()),
        salarySteps: toSalarySteps(contract.salarySteps),
        jobTitle: contract.jobTitle,
        currency: contract.currency,
        allowances: contract.allowances.map((allowance) => ({
          label: allowance.category.name,
          amount: Number(allowance.amount.toString()),
          frequency: allowance.frequency,
          isTaxable: allowance.isTaxable,
          treatment: resolveContractAllowanceTreatment({
            contractIsTaxable: allowance.isTaxable,
            asOf: periodEnd.toISOString().slice(0, 10),
            category: storedTreatmentFromFields(allowance.category),
          }),
        })),
      })),
    });

    let baseSalary: number | null = null;
    let monthlyAllowances: number | null = null;
    let grossPay: number | null = null;
    let monthlyTaxableEarnings: number | null = null;
    let currency: string | null = null;
    let positionTitle: string | null = null;

    const titleSource = currentContract ?? coverage.segments[0] ?? null;
    if (titleSource || currentContract) {
      const titleContract = currentContract ?? contracts[0] ?? null;
      positionTitle = resolveEmployeePositionTitle({
        jobDescriptionTitle: attachedJobDescriptionTitle({
          contractTitle: titleContract?.jobDescription?.title,
          assignmentTitle: employee.assignments[0]?.jobDescription?.title,
          positionTitle: employee.position?.jobDescriptions[0]?.title,
        }),
        assignmentPositionTitle: employee.assignments[0]?.position?.title,
        positionTitle: employee.position?.title,
        contractJobTitle: titleContract?.jobTitle ?? null,
      });
    }

    if (currentContract) {
      baseSalary = currentContract.baseSalary == null ? null : Number(currentContract.baseSalary.toString());
      currency = currentContract.currency;
    } else if (coverage.segments[0]) {
      baseSalary = coverage.segments[0].salaryUnknown ? null : coverage.segments[0].baseSalary;
      currency = coverage.segments[0].currency;
    }

    if (coverage.segments.length > 0) {
      let allowancesCents = 0;
      let taxableAllowancesCents = 0;
      let baseCents = 0;
      for (const segment of coverage.segments) {
        const prorated = prorateContractSegment(segment);
        baseCents = addCents(baseCents, toCents(prorated.baseSalary));
        for (const allowance of prorated.allowances) {
          const proratedCents = toCents(allowance.proratedAmount);
          allowancesCents = addCents(allowancesCents, proratedCents);
          taxableAllowancesCents = addCents(
            taxableAllowancesCents,
            toCents(taxableSplitAmount(allowance, "paye")),
          );
        }
      }
      monthlyAllowances = fromCents(allowancesCents);
      // Part of the month has no salary yet, so there is no total to show.
      if (!coverage.segments.some((segment) => segment.salaryUnknown)) {
        grossPay = fromCents(addCents(baseCents, allowancesCents));
        monthlyTaxableEarnings = fromCents(
          addCents(baseCents, taxableAllowancesCents),
        );
      }
      currency = currency ?? coverage.segments[0]?.currency ?? null;
    }

    const bankAccounts = resolveBankAccountsForReadiness({
      employeeAccounts: employee.bankAccounts.map((account) => ({
        id: account.id,
        bankName: account.bankName,
        branchName: account.branchName,
        accountNumber: account.accountNumber,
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
      hasCurrentContract: currentContract != null,
      baseSalary,
      payBasis: currentContract?.payBasis ?? null,
      nisNumber: employee.nisNumber?.trim() || null,
      birNumber: employee.birNumber?.trim() || null,
      paymentMethod: profile?.paymentMethod ?? "BANK_TRANSFER",
      bankAccounts,
      exemptFromNis: profile?.exemptFromNis ?? false,
      exemptFromPaye: profile?.exemptFromPaye ?? false,
    });

    return {
      employeeId: employee.id,
      employeeNumber: employee.employeeNumber,
      displayName: `${employee.firstName} ${employee.lastName}`,
      workforceCategory: employee.workforceCategory,
      workforceCategoryLabel: workforceCategoryBadgeLabel(
        employee.workforceCategory,
      ),
      departmentName: employee.department?.name ?? null,
      positionTitle,
      payFrequency: profile?.payFrequency ?? null,
      currency,
      baseSalary,
      payBasis: currentContract?.payBasis ?? "SALARIED",
      monthlyAllowances,
      // A daily or hourly rate is not a month's pay: no monthly figures.
      grossPay: isSalaried(currentContract?.payBasis) ? grossPay : null,
      monthlyTaxableEarnings: isSalaried(currentContract?.payBasis) ? monthlyTaxableEarnings : null,
      hasCurrentContract: currentContract != null,
      paidDays: coverage.workedDays,
      unpaidGapDays: coverage.unpaidGapDays,
      segmentCount: coverage.segments.length,
      coverageNote: coverage.detail,
      isReady: profile != null && readiness.isReady,
    };
  });

  return {
    rows,
    totalCount: rows.length,
    groupCounts,
    coveragePeriodLabel,
  };
}
