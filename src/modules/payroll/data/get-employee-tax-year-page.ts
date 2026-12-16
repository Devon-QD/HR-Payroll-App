import { userNames } from "@/src/lib/user-names";
import { decidedAction, didSteps, type DidStep } from "@/src/lib/who-did-what";
import { prisma } from "@/lib/prisma";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { listSavedAnnualProjections } from "@/src/modules/payroll/data/get-annual-paye-projections";
import { listEarningTreatmentOverrides } from "@/src/modules/payroll/data/get-earning-treatment-overrides";
import { getEmployeePriorEmploymentYtds } from "@/src/modules/payroll/data/get-employee-prior-employment";
import { getEmployeeTaxProfile } from "@/src/modules/payroll/data/get-employee-tax-profile";
import { getPayeTaxConfigAsOf } from "@/src/modules/payroll/data/get-paye-tax-config";
import { listEmployeeStatutoryOverrides } from "@/src/modules/payroll/data/get-statutory-overrides";
import {
  annualiseMonthly,
  classifyAllowancePeriod,
  resolveContractAllowanceTreatment,
  storedTreatmentFromFields,
} from "@/src/modules/payroll/lib/allowance-classification";
import {
  computeAnnualPayeProjection,
  type AnnualPayeProjectionResult,
  type ContractPayRunRate,
} from "@/src/modules/payroll/lib/annual-paye-projection";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { isTaxableFromTreatment } from "@/src/modules/payroll/lib/earning-treatment";
import { toPayeConfigInput } from "@/src/modules/payroll/lib/paye-contribution";
import {
  applyRecurringItemsForPeriod,
} from "@/src/modules/payroll/lib/recurring-payroll-items";
import type { PayFrequencyCode } from "@/src/modules/payroll/lib/remaining-payroll-periods";
import { resolveContinuousEmploymentEnd } from "@/src/modules/payroll/lib/continuous-employment";
import {
  resolveEmployeeTaxPayeInputs,
  type ResolvedEmployeeTaxPayeInputs,
} from "@/src/modules/payroll/lib/resolve-employee-tax-paye-inputs";
import { td1ClaimFromProfile } from "@/src/modules/payroll/lib/td1-resolution";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";
import { loadEmployeeRecurringItems } from "@/src/modules/payroll/services/recurring-payroll-balances";
import { resolveStatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import { toNisClassZRateInputs } from "@/src/modules/payroll/data/get-nis-class-z-rates";
import {
  computeEmployeeNisStatutory,
  toNisClassInputs,
} from "@/src/modules/payroll/lib/nis-contribution";
import { countMondaysInRange } from "@/src/modules/payroll/lib/contribution-weeks";

export type TaxYearPostedPayslipRow = {
  id: string;
  periodKey: string;
  periodName: string;
  periodEnd: string;
  runNumber: string;
  payRunId: string;
  grossPay: number;
  taxableEarnings: number;
  paye: number;
  nisEmployee: number;
  healthSurcharge: number;
  netPay: number;
  currency: string;
};

export type TaxYearAdjustmentListRow = {
  id: string;
  adjustmentType: string;
  adjustmentValue: number;
  reason: string;
  status: string;
  effectiveFrom: string;
  enteredByUserId: string;
  approvedByUserId: string | null;
  people: DidStep[];
  rejectedReason: string | null;
  updatedAt: string;
};

export type EmployeeTaxYearPageData = {
  employee: {
    id: string;
    displayName: string;
    employeeNumber: string;
    departmentName: string | null;
    positionTitle: string | null;
    hireDate: string | null;
  };
  taxYear: number;
  taxProfile: Awaited<ReturnType<typeof getEmployeeTaxProfile>>;
  taxProfileSummary: ResolvedEmployeeTaxPayeInputs;
  priorEmployment: Awaited<ReturnType<typeof getEmployeePriorEmploymentYtds>>;
  postedPayslips: TaxYearPostedPayslipRow[];
  statutoryOverrides: Awaited<
    ReturnType<typeof listEmployeeStatutoryOverrides>
  >;
  /** Live annual PAYE projection (includes approved adjustments). */
  annualProjection: AnnualPayeProjectionResult | null;
  savedProjections: Awaited<ReturnType<typeof listSavedAnnualProjections>>;
  taxYearAdjustments: TaxYearAdjustmentListRow[];
  earningTreatmentOverrides: Awaited<
    ReturnType<typeof listEarningTreatmentOverrides>
  >;
  componentOptions: Array<{ id: string; code: string; name: string }>;
  projectionContext: {
    payFrequency: PayFrequencyCode;
    monthlyBasicSalary: number | null;
    contractEndDate: string | null;
    employmentEndDate: string | null;
    currency: string;
    payeConfigVersionLabel: string | null;
  };
};

function sumApprovedAdjustments(
  rows: Array<{
    adjustmentType: string;
    adjustmentValue: { toString(): string };
    status: string;
  }>,
  type: string,
): number {
  return rows
    .filter((row) => row.status === "APPROVED" && row.adjustmentType === type)
    .reduce((sum, row) => sum + Number(row.adjustmentValue.toString()), 0);
}

/** Latest approved absolute override (rows expected newest-first). */
function latestApprovedAbsolute(
  rows: Array<{
    adjustmentType: string;
    adjustmentValue: { toString(): string };
    status: string;
  }>,
  type: string,
): number | null {
  const row = rows.find(
    (entry) => entry.status === "APPROVED" && entry.adjustmentType === type,
  );
  if (!row) {
    return null;
  }
  const value = Number(row.adjustmentValue.toString());
  return Number.isFinite(value) ? value : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Employee NIS still to come this tax year: the weekly rate for the run-rate
 * pay (NIS schedule in force on the first Monday left) × Mondays left after `asOfDate`
 * up to the employment end. Null when no NIS schedule covers that date, so
 * the caller can fall back to the posted-payslip average.
 */
async function projectRemainingEmployeeNis(input: {
  year: number;
  asOfDate: Date;
  employmentStart: Date | null;
  employmentEnd: Date | null;
  monthlyNisEarnings: number;
  dateOfBirth: Date | null;
  profile: {
    exemptFromNis: boolean;
    receivingNisRetirementBenefit: boolean;
    nisCategoryOverride: string | null;
    nisOverrideEffectiveFrom: Date | null;
    nisOverrideEffectiveTo: Date | null;
  } | null;
}): Promise<number | null> {
  const yearStart = new Date(Date.UTC(input.year, 0, 1, 12));
  const yearEnd = new Date(Date.UTC(input.year, 11, 31, 12));
  const dayAfterAsOf = new Date(
    Date.UTC(
      input.asOfDate.getUTCFullYear(),
      input.asOfDate.getUTCMonth(),
      input.asOfDate.getUTCDate(),
      12,
    ) + DAY_MS,
  );
  let from = dayAfterAsOf > yearStart ? dayAfterAsOf : yearStart;
  if (input.employmentStart) {
    const hired = new Date(
      Date.UTC(
        input.employmentStart.getUTCFullYear(),
        input.employmentStart.getUTCMonth(),
        input.employmentStart.getUTCDate(),
        12,
      ),
    );
    if (hired > from) from = hired;
  }
  let to = yearEnd;
  if (input.employmentEnd) {
    const ended = new Date(
      Date.UTC(
        input.employmentEnd.getUTCFullYear(),
        input.employmentEnd.getUTCMonth(),
        input.employmentEnd.getUTCDate(),
        12,
      ),
    );
    if (ended < to) to = ended;
  }
  if (to < from) return 0;
  if (input.profile?.exemptFromNis) return 0;
  if (input.monthlyNisEarnings <= 0) return 0;

  // NIS is charged per Monday, and new rates start on a Monday (e.g. 2027
  // rates from 4 Jan 2027), so read the schedule on the first Monday left.
  const firstMonday = new Date(from.getTime());
  while (firstMonday.getUTCDay() !== 1) {
    firstMonday.setUTCDate(firstMonday.getUTCDate() + 1);
  }
  if (firstMonday > to) return 0;

  const bundle = await resolveStatutoryConfigBundle(firstMonday);
  if (bundle.nisClasses.length === 0) return null;

  const nis = computeEmployeeNisStatutory({
    monthlySalary: input.monthlyNisEarnings,
    classes: toNisClassInputs(bundle.nisClasses),
    classZRates: toNisClassZRateInputs(bundle.classZRates),
    dateOfBirth: input.dateOfBirth,
    asOf: firstMonday,
    exemptFromNis: false,
    receivingNisRetirementBenefit:
      input.profile?.receivingNisRetirementBenefit ?? false,
    categoryOverride: (input.profile?.nisCategoryOverride ??
      null) as Parameters<
      typeof computeEmployeeNisStatutory
    >[0]["categoryOverride"],
    overrideEffectiveFrom: input.profile?.nisOverrideEffectiveFrom,
    overrideEffectiveTo: input.profile?.nisOverrideEffectiveTo,
    eligibilityConfig: bundle.nisEligibility,
  });
  // Only normal employee NIS is a TD1 qualifying deduction (as on the payslip).
  if (nis.category !== "NORMAL" || nis.belowMinimum) return 0;

  return roundToCents(nis.employeeWeekly * countMondaysInRange(from, to));
}

export async function getEmployeeTaxYearPage(
  employeeId: string,
  taxYear?: number,
): Promise<EmployeeTaxYearPageData | null> {
  const year =
    taxYear ?? taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));
  const asOfKey = `${year}-12-31`;

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      firstName: true,
      lastName: true,
      employeeNumber: true,
      hireDate: true,
      terminationDate: true,
      dateOfBirth: true,
      department: { select: { name: true } },
      position: { select: { title: true } },
      payrollProfile: {
        select: {
          payFrequency: true,
          exemptFromNis: true,
          receivingNisRetirementBenefit: true,
          nisCategoryOverride: true,
          nisOverrideEffectiveFrom: true,
          nisOverrideEffectiveTo: true,
        },
      },
      contracts: {
        where: { status: { in: ["ACTIVE", "SUPERSEDED", "APPROVED"] } },
        orderBy: [{ startDate: "asc" }],
        select: {
          id: true,
          isCurrent: true,
          status: true,
          startDate: true,
          endDate: true,
          terminationDate: true,
          sourceContractId: true,
          baseSalary: true,
          currency: true,
          jobTitle: true,
          allowances: {
            select: {
              amount: true,
              frequency: true,
              isTaxable: true,
              category: {
                select: {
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
      },
    },
  });

  if (!employee) {
    return null;
  }

  const [
    taxProfile,
    priorEmployment,
    postedRows,
    statutoryOverrides,
    payeConfig,
    savedProjections,
    adjustmentRows,
    earningTreatmentOverrides,
    componentDefs,
    recurringItems,
  ] = await Promise.all([
    getEmployeeTaxProfile(employeeId, year),
    getEmployeePriorEmploymentYtds(employeeId, year),
    prisma.payslip.findMany({
      where: {
        employeeId,
        status: "POSTED",
        payrollPeriod: { year },
      },
      orderBy: [
        { payrollPeriod: { periodEnd: "asc" } },
        { createdAt: "asc" },
      ],
      select: {
        id: true,
        currency: true,
        grossPay: true,
        monthlyTaxableEarnings: true,
        payeAmount: true,
        nisEmployeeAmount: true,
        healthSurchargeAmount: true,
        netPay: true,
        payRun: { select: { id: true, runNumber: true } },
        payrollPeriod: {
          select: {
            periodKey: true,
            name: true,
            periodEnd: true,
          },
        },
      },
    }),
    listEmployeeStatutoryOverrides(employeeId, year),
    getPayeTaxConfigAsOf(asOfKey),
    listSavedAnnualProjections(employeeId, year),
    prisma.employeeTaxYearAdjustment.findMany({
      where: { employeeId, taxYear: year },
      orderBy: [{ createdAt: "desc" }],
    }),
    listEarningTreatmentOverrides(employeeId),
    prisma.payrollComponentDefinition.findMany({
      where: {
        organizationId: employee.organizationId,
        isActive: true,
        kind: "EARNING",
      },
      orderBy: [{ code: "asc" }],
      select: { id: true, code: true, name: true },
    }),
    loadEmployeeRecurringItems(prisma, employeeId),
  ]);

  const taxProfileSummary = resolveEmployeeTaxPayeInputs({
    taxYear: year,
    taxProfile: taxProfile
      ? {
          taxCalculationMethod: taxProfile.taxCalculationMethod,
          taxProfileStatus: taxProfile.taxProfileStatus,
          personalAllowance:
            taxProfile.personalAllowance != null
              ? Number(taxProfile.personalAllowance)
              : null,
          personalAllowanceSource: taxProfile.personalAllowanceSource,
          td1OtherApprovedAnnual:
            taxProfile.td1OtherApprovedAnnual != null
              ? Number(taxProfile.td1OtherApprovedAnnual)
              : null,
          cumulativeCalculationEnabled: taxProfile.cumulativeCalculationEnabled,
          previousEmploymentStatus: taxProfile.previousEmploymentStatus,
          previousEmploymentDeclared: taxProfile.previousEmploymentDeclared,
          previousEmploymentVerified: taxProfile.previousEmploymentVerified,
          otherEmolumentIncomeStatus: taxProfile.otherEmolumentIncomeStatus,
          birDirectionPresent: taxProfile.birDirectionPresent,
          birDirectionReference: taxProfile.birDirectionReference,
        }
      : null,
    priorEmployment: priorEmployment.totals,
  });

  const postedPayslips: TaxYearPostedPayslipRow[] = postedRows.map((row) => ({
    id: row.id,
    periodKey: row.payrollPeriod.periodKey,
    periodName: row.payrollPeriod.name,
    periodEnd: row.payrollPeriod.periodEnd.toISOString().slice(0, 10),
    runNumber: row.payRun.runNumber,
    payRunId: row.payRun.id,
    grossPay: Number(row.grossPay.toString()),
    taxableEarnings: Number(row.monthlyTaxableEarnings.toString()),
    paye: Number(row.payeAmount.toString()),
    nisEmployee: Number(row.nisEmployeeAmount.toString()),
    healthSurcharge: Number(row.healthSurchargeAmount.toString()),
    netPay: Number(row.netPay.toString()),
    currency: row.currency,
  }));

  const currentEmployerActual = {
    taxableEarnings:
      postedPayslips.reduce((sum, row) => sum + row.taxableEarnings, 0) +
      sumApprovedAdjustments(adjustmentRows, "TAXABLE_EARNINGS"),
    paye: postedPayslips.reduce((sum, row) => sum + row.paye, 0),
    employeeNis:
      postedPayslips.reduce((sum, row) => sum + row.nisEmployee, 0) +
      sumApprovedAdjustments(adjustmentRows, "NIS"),
    pensionContribution: sumApprovedAdjustments(adjustmentRows, "PENSION"),
    otherQualifyingContribution: sumApprovedAdjustments(
      adjustmentRows,
      "QUALIFYING_DEDUCTION",
    ),
  };

  const nonTaxableEarningsAdj = sumApprovedAdjustments(
    adjustmentRows,
    "NON_TAXABLE_EARNINGS",
  );
  const healthSurchargeAdj = sumApprovedAdjustments(
    adjustmentRows,
    "HEALTH_SURCHARGE",
  );

  const lastPostedEnd = postedPayslips.at(-1)?.periodEnd ?? null;
  const asOfDate = lastPostedEnd
    ? new Date(`${lastPostedEnd}T00:00:00.000Z`)
    : new Date();

  const payFrequency = (employee.payrollProfile?.payFrequency ??
    "MONTHLY") as PayFrequencyCode;
  const currentContract =
    employee.contracts.find((contract) => contract.isCurrent) ??
    employee.contracts.at(-1) ??
    null;
  const monthlyBasicSalary =
    currentContract?.baseSalary != null
      ? Number(currentContract.baseSalary.toString())
      : null;
  const allowanceAsOf = asOfDate.toISOString().slice(0, 10);
  const travelLimit = payRulesOn((await getPayRules(employee.organizationId)).versions, allowanceAsOf).travelLimit;
  let monthlyTaxableAllowances = 0;
  let monthlyNonTaxableAllowances = 0;
  let monthlyNisAssessableAllowances = 0;
  for (const row of currentContract?.allowances ?? []) {
    if (row.frequency !== "MONTHLY") continue;
    const split = classifyAllowancePeriod({
      ...resolveContractAllowanceTreatment({
        contractIsTaxable: row.isTaxable,
        asOf: allowanceAsOf,
        category: storedTreatmentFromFields(row.category),
      }),
      amount: Number(row.amount.toString()),
      travellingDispensationCeiling: travelLimit,
    });
    monthlyTaxableAllowances = roundToCents(
      monthlyTaxableAllowances + split.payeTaxable,
    );
    monthlyNonTaxableAllowances = roundToCents(
      monthlyNonTaxableAllowances + split.nonTaxable,
    );
    monthlyNisAssessableAllowances = roundToCents(
      monthlyNisAssessableAllowances + split.nisAssessable,
    );
  }
  const monthlyBasic = monthlyBasicSalary ?? 0;
  const contractRunRate: ContractPayRunRate = {
    monthlyBasic,
    monthlyTaxableAllowances,
    monthlyNonTaxableAllowances,
    annualBasic: annualiseMonthly(monthlyBasic),
    annualTaxableAllowances: annualiseMonthly(monthlyTaxableAllowances),
    annualNonTaxableAllowances: annualiseMonthly(monthlyNonTaxableAllowances),
    annualPayeEmoluments: annualiseMonthly(
      roundToCents(monthlyBasic + monthlyTaxableAllowances),
    ),
  };
  const contractEndDate = currentContract?.endDate
    ? currentContract.endDate.toISOString().slice(0, 10)
    : null;
  const continuousEmployment = resolveContinuousEmploymentEnd({
    contracts: employee.contracts,
    employeeTerminationDate: employee.terminationDate,
    asOf: asOfDate,
  });
  const employmentEndDate = continuousEmployment.endDate;

  const currency =
    postedPayslips[0]?.currency ?? currentContract?.currency ?? "TTD";

  const treatmentMap = new Map(
    earningTreatmentOverrides
      .filter((row) => row.status === "APPROVED")
      .map((row) => [
        row.componentDefinitionId,
        {
          isTaxable: isTaxableFromTreatment(
            row.taxTreatment as
              | "TAXABLE_EMPLOYMENT"
              | "NON_TAXABLE"
              | "NIS_ONLY"
              | "PAYE_EXEMPT",
          ),
          includeInProjectedEarnings: row.includeInProjectedEarnings,
        },
      ]),
  );

  const projectionAsOf = new Date(`${year}-12-31T00:00:00.000Z`);
  const recurringForProjection = applyRecurringItemsForPeriod(
    recurringItems,
    new Date(`${year}-01-01T00:00:00.000Z`),
    projectionAsOf,
    treatmentMap,
  );
  const recurringTaxablePerPeriod = recurringForProjection
    .filter((line) => line.kind === "EARNING")
    .filter((line) => {
      const defId = recurringItems.find(
        (item) => item.definition.code === line.code,
      )?.definition.id;
      const treatment = defId ? treatmentMap.get(defId) : undefined;
      if (treatment && treatment.includeInProjectedEarnings === false) {
        return false;
      }
      return line.isTaxable;
    })
    .reduce((sum, line) => sum + line.amount, 0);

  const projectedEarningsAdj = sumApprovedAdjustments(
    adjustmentRows,
    "PROJECTED_EARNINGS",
  );
  const projectedTaxablePerRemainingPeriod =
    (monthlyBasicSalary ?? 0) +
    monthlyTaxableAllowances +
    recurringTaxablePerPeriod +
    projectedEarningsAdj;

  const projectedNisRemainingTotal = await projectRemainingEmployeeNis({
    year,
    asOfDate,
    employmentStart: employee.hireDate,
    employmentEnd: employmentEndDate,
    monthlyNisEarnings:
      (monthlyBasicSalary ?? 0) +
      monthlyNisAssessableAllowances +
      recurringTaxablePerPeriod +
      projectedEarningsAdj,
    dateOfBirth: employee.dateOfBirth,
    profile: employee.payrollProfile,
  });

  const personalAllowanceAdj = sumApprovedAdjustments(
    adjustmentRows,
    "PERSONAL_ALLOWANCE",
  );
  const personalAllowanceOverride =
    taxProfileSummary.personalAllowanceOverride != null ||
    personalAllowanceAdj !== 0
      ? (taxProfileSummary.personalAllowanceOverride ?? 0) + personalAllowanceAdj
      : null;

  const manualTaxAdjustment =
    sumApprovedAdjustments(adjustmentRows, "PAYE") +
    sumApprovedAdjustments(adjustmentRows, "OTHER_TAX") +
    sumApprovedAdjustments(adjustmentRows, "TAX_RATE_INSTRUCTION");

  const remainingPeriodsOverride = latestApprovedAbsolute(
    adjustmentRows,
    "REMAINING_PERIOD",
  );
  const nisPortionOverride = latestApprovedAbsolute(
    adjustmentRows,
    "NIS_DEDUCTIBLE_PORTION",
  );
  const deductionCapOverride = latestApprovedAbsolute(
    adjustmentRows,
    "APPROVED_DEDUCTION_CAP",
  );

  let annualProjection: AnnualPayeProjectionResult | null = null;

  if (payeConfig) {
    const statutoryConfig = toPayeConfigInput(payeConfig);
    // An authorised allowance cannot raise the statutory ceiling.
    const config =
      personalAllowanceOverride == null
        ? statutoryConfig
        : {
            ...statutoryConfig,
            personalAllowanceAnnual: Math.min(
              statutoryConfig.personalAllowanceAnnual,
              Math.max(0, personalAllowanceOverride),
            ),
          };

    const verified = priorEmployment.verifiedTotals;
    annualProjection = computeAnnualPayeProjection({
      taxYear: year,
      asOfDate,
      payFrequency,
      employmentStartDate: employee.hireDate,
      employmentEndDate,
      config,
      personalAllowanceOverride,
      previousEmployerVerified:
        priorEmployment.totals.recordCount === 0 ||
        priorEmployment.totals.allVerified,
      includeUnverifiedPreviousInPreview: true,
      previousEmployer: {
        taxableEarnings:
          verified.taxableIncomeYtd +
          sumApprovedAdjustments(adjustmentRows, "PREVIOUS_INCOME"),
        paye:
          verified.payeDeductedYtd +
          sumApprovedAdjustments(adjustmentRows, "PREVIOUS_PAYE"),
        employeeNis: verified.nisEmployeeYtd,
        pensionContribution: 0,
        otherQualifyingContribution: verified.otherApprovedDeductionsYtd,
      },
      currentEmployerActual,
      projectedTaxablePerRemainingPeriod,
      contractRunRate,
      projectedNisPerRemainingPeriod:
        postedPayslips.length > 0
          ? currentEmployerActual.employeeNis / postedPayslips.length
          : 0,
      projectedNisRemainingTotal,
      td1OtherApprovedAnnual: taxProfileSummary.td1OtherApprovedAnnual,
      td1Claim: td1ClaimFromProfile(
        taxProfile
          ? {
              td1TaxMode: taxProfile.td1TaxMode,
              td1DeclarationStatus: taxProfile.td1DeclarationStatus,
              td1Submitted: taxProfile.td1Submitted,
              td1ApprovedByIrd: taxProfile.td1ApprovedByIrd,
              personalAllowance:
                taxProfile.personalAllowance != null
                  ? Number(taxProfile.personalAllowance)
                  : null,
              personalAllowanceEligible: taxProfile.personalAllowanceEligible,
              td1PersonalAllowanceClaimed: taxProfile.td1PersonalAllowanceClaimed,
              td1NisClaimed: taxProfile.td1NisClaimed,
              td1GroupPensionAnnual:
                taxProfile.td1GroupPensionAnnual != null
                  ? Number(taxProfile.td1GroupPensionAnnual)
                  : null,
              td1UseDeclaredTotal: taxProfile.td1UseDeclaredTotal,
              td1DeclaredTotalAnnual:
                taxProfile.td1DeclaredTotalAnnual != null
                  ? Number(taxProfile.td1DeclaredTotalAnnual)
                  : null,
              td1AllowableNisAnnual:
                taxProfile.td1AllowableNisAnnual != null
                  ? Number(taxProfile.td1AllowableNisAnnual)
                  : null,
              td1PensionAnnual:
                taxProfile.td1PensionAnnual != null
                  ? Number(taxProfile.td1PensionAnnual)
                  : null,
              td1AnnuityAnnual:
                taxProfile.td1AnnuityAnnual != null
                  ? Number(taxProfile.td1AnnuityAnnual)
                  : null,
              td1HomeAcquisitionAnnual:
                taxProfile.td1HomeAcquisitionAnnual != null
                  ? Number(taxProfile.td1HomeAcquisitionAnnual)
                  : null,
              td1TertiaryEducationAnnual:
                taxProfile.td1TertiaryEducationAnnual != null
                  ? Number(taxProfile.td1TertiaryEducationAnnual)
                  : null,
              td1AlimonyAnnual:
                taxProfile.td1AlimonyAnnual != null
                  ? Number(taxProfile.td1AlimonyAnnual)
                  : null,
              td1OtherQualifyingAnnual:
                taxProfile.td1OtherQualifyingAnnual != null
                  ? Number(taxProfile.td1OtherQualifyingAnnual)
                  : null,
              td1OtherSeparateAnnual:
                taxProfile.td1OtherSeparateAnnual != null
                  ? Number(taxProfile.td1OtherSeparateAnnual)
                  : null,
              td1TaxCreditsAnnual:
                taxProfile.td1TaxCreditsAnnual != null
                  ? Number(taxProfile.td1TaxCreditsAnnual)
                  : null,
              td1OtherApprovedAnnual:
                taxProfile.td1OtherApprovedAnnual != null
                  ? Number(taxProfile.td1OtherApprovedAnnual)
                  : null,
              otherEmolumentIncomeStatus: taxProfile.otherEmolumentIncomeStatus,
              birDirectionPresent: taxProfile.birDirectionPresent,
            }
          : null,
      ),
      manualTaxAdjustment,
      formulaOverrides: {
        remainingPeriods: remainingPeriodsOverride,
        nisDeductiblePortion: nisPortionOverride,
        approvedDeductionCapAnnual: deductionCapOverride,
      },
    });

    if (nonTaxableEarningsAdj !== 0) {
      annualProjection.warnings.push(
        `Non-taxable earnings adjustment ${nonTaxableEarningsAdj.toFixed(2)} recorded (does not change PAYE chargeable income).`,
      );
    }
    if (healthSurchargeAdj !== 0) {
      annualProjection.warnings.push(
        `Health surcharge YTD adjustment ${healthSurchargeAdj.toFixed(2)} recorded (informational for payroll; not part of PAYE chargeable income).`,
      );
    }
  }

  const adjustmentNames = await userNames(adjustmentRows.flatMap((row) => [row.enteredByUserId, row.approvedByUserId]));
  const taxYearAdjustments: TaxYearAdjustmentListRow[] = adjustmentRows.map(
    (row) => ({
      id: row.id,
      adjustmentType: row.adjustmentType,
      adjustmentValue: Number(row.adjustmentValue.toString()),
      reason: row.reason,
      status: row.status,
      effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10),
      enteredByUserId: row.enteredByUserId,
      approvedByUserId: row.approvedByUserId,
      people: didSteps(adjustmentNames, [
        { action: "Entered", userId: row.enteredByUserId, at: row.createdAt },
        { action: decidedAction(row.status), userId: row.approvedByUserId, at: row.approvedAt },
      ]),
      rejectedReason: row.rejectedReason,
      updatedAt: row.updatedAt.toISOString(),
    }),
  );

  return {
    employee: {
      id: employee.id,
      displayName: `${employee.firstName} ${employee.lastName}`.trim(),
      employeeNumber: employee.employeeNumber,
      departmentName: employee.department?.name ?? null,
      positionTitle:
        employee.position?.title ?? currentContract?.jobTitle ?? null,
      hireDate: employee.hireDate
        ? employee.hireDate.toISOString().slice(0, 10)
        : null,
    },
    taxYear: year,
    taxProfile,
    taxProfileSummary,
    priorEmployment,
    postedPayslips,
    statutoryOverrides,
    annualProjection,
    savedProjections,
    taxYearAdjustments,
    earningTreatmentOverrides,
    componentOptions: componentDefs,
    projectionContext: {
      payFrequency,
      monthlyBasicSalary,
      contractEndDate,
      employmentEndDate: employmentEndDate
        ? employmentEndDate.toISOString().slice(0, 10)
        : null,
      currency,
      payeConfigVersionLabel: payeConfig?.versionLabel ?? null,
    },
  };
}
