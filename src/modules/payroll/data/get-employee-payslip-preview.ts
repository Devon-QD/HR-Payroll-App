import { leaveCountsForPayWhere } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { loadExtendedSickPay, type ExtendedSickPayInputs } from "@/src/modules/payroll/data/load-extended-sick-pay";
import { extendedSickLines, settleHeldDays, type SickPayDay } from "@/src/modules/payroll/lib/extended-sick-pay";
import type { SettledMonth } from "@/src/modules/payroll/lib/posted-month";
import type { Prisma } from "@/generated/prisma/client";
import { holidayNames, loadPeriodHours, type PeriodHours } from "@/src/modules/payroll/data/get-period-hours";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { PAY_RULES_DEFAULT, payRulesOn, salariedHourlyRate, weekdaysBetween, type PayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";
import { toMonthlyPeriodAmount } from "@/src/modules/payroll/lib/payslip-preview";
import { paidLeaveDays } from "@/src/modules/payroll/lib/time-off-pay";
import { hoursNotApprovedReason, hoursPay, monthPeriodKey, type HoursSegment } from "@/src/modules/payroll/lib/hours-pay";
import type { OvertimeVersion } from "@/src/modules/payroll/lib/overtime-rules";
import type { DeductionCode, EarningCode } from "@/src/modules/payroll/lib/pay-line-codes";
import type { PayslipLineDetailVisibility } from "@/src/modules/payroll/lib/payslip-appearance";
import { getOrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";
import { prisma } from "@/lib/prisma";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import {
  getVerifiedEmployeeOpeningYtdAmountsBatch,
  type EmployeeOpeningYtdAmounts,
} from "@/src/modules/payroll/data/get-employee-opening-ytd";
import {
  getEmployeePayrollSetups,
  type EmployeePayrollSetup,
} from "@/src/modules/payroll/data/get-employee-payroll-setup";
import { getSessionPayslipPresentation } from "@/src/modules/payroll/data/get-payslip-appearance";
import {
  getEmployeesStatutoryYtdBeforePeriod,
  type EmployeeStatutoryYtdBeforePeriod,
} from "@/src/modules/payroll/data/get-payslip-ytd";
import {
  resolveStatutoryConfigBundle,
  toPayslipStatutorySnapshot,
} from "@/src/modules/payroll/data/get-statutory-bundle";
import { toHealthConfigInput } from "@/src/modules/payroll/lib/health-surcharge";
import { toNisClassInputs } from "@/src/modules/payroll/lib/nis-contribution";
import { toNisClassZRateInputs } from "@/src/modules/payroll/data/get-nis-class-z-rates";
import { toPayeConfigInput } from "@/src/modules/payroll/lib/paye-contribution";
import { resolveEmployeeTaxPayeInputs } from "@/src/modules/payroll/lib/resolve-employee-tax-paye-inputs";
import { td1ClaimFromProfile } from "@/src/modules/payroll/lib/td1-resolution";
import {
  monthsElapsedFromPeriodEnd,
  shouldUseCumulativePaye,
} from "@/src/modules/payroll/lib/cumulative-paye";
import { evaluatePayeExceptions } from "@/src/modules/payroll/lib/paye-exceptions";
import {
  getApprovedStatutoryOverridesForPeriodBatch,
  type StatutoryOverrideAmounts,
} from "@/src/modules/payroll/data/get-statutory-overrides";
import {
  assemblePayslipPreview,
  type LeaveCutMark,
  type PayslipEarningInput,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";
import {
  resolveContractAllowanceTreatment,
  storedTreatmentFromFields,
} from "@/src/modules/payroll/lib/allowance-classification";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { formatDisplayDate } from "@/src/lib/format";
import { SALARY_UNKNOWN } from "@/src/modules/payroll/lib/payroll-readiness";
import type { PayslipStatutorySnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import {
  buildPayslipContractPeriodBreakdowns,
  formatContractPeriodSalaryDetail,
  formatContractPeriodSalaryLabel,
  prorateContractSegment,
  nisAssessableEarningsForContractSegment,
  taxableEarningsForContractSegment,
} from "@/src/modules/payroll/lib/payslip-contract-periods";
import {
  calculateCalendarOverlapDays,
  toSalarySteps,
  employmentContractsOverlappingPeriodWhere,
  resolveContractPaySegments,
} from "@/src/modules/payroll/lib/payroll-period-adjustments";
import {
  getApprovedEarningTreatmentOverridesForPeriodBatch,
  type ApprovedEarningTreatmentOverride,
} from "@/src/modules/payroll/data/get-earning-treatment-overrides";
import {
  applyRecurringItemsForPeriod,
  settledRecurringLines,
  type RecurringItemInput,
} from "@/src/modules/payroll/lib/recurring-payroll-items";
import type { FinalPayLoanChoice } from "@/src/modules/payroll/lib/recurring-payroll-items";
import { loadEmployeesRecurringItems } from "@/src/modules/payroll/services/recurring-payroll-balances";
import { loadLeavePayoutBalances, type ContractLeavePayout } from "@/src/modules/payroll/data/get-leave-payout-balances";
import {
  LEAVE_PAYOUT_LABEL,
  contractDayHours,
  leavePayoutAmount,
  leavePayoutHourlyRate,
  leavePayoutQuantity,
} from "@/src/modules/payroll/lib/leave-payout";
import { leaveIsLostAtContractEnd } from "@/src/modules/hr/lib/leave-year";
import { loadSteppedLeave, type SteppedLeaveGroup } from "@/src/modules/payroll/data/get-stepped-leave";
import { getLeaveIdsWithoutPay } from "@/src/modules/hr/data/leave-event-access";
import { calendarDates, leavePayInPeriod } from "@/src/modules/payroll/lib/leave-pay-steps";
import { SEVERANCE_LABEL, severancePay } from "@/src/modules/payroll/lib/severance";
import { backPayLines } from "@/src/modules/payroll/lib/back-pay";
import { nisBenefitDetail, nisBenefitLabel, nisTopUpAmount, nisTopUpLabel, takenOffForLeave } from "@/src/modules/payroll/lib/nis-benefit";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfDate,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";

export type { PayslipPreview };

/** Presentation metadata for the payslip document (not used in calculations). */
export type PayslipDocumentMeta = {
  organizationName: string;
  jobTitle: string | null;
  departmentName: string | null;
  /**
   * Live watermark URL for screen/print. Not snapshotted.
   * `null` = no background; omit/undefined falls back to the packaged default.
   */
  watermarkSrc?: string | null;
  /**
   * Display-only. Read at render time and stripped before a snapshot is frozen.
   * Absent values are omitted from the document rather than filled in.
   */
  legalName?: string | null;
  shortName?: string | null;
  organizationCode?: string | null;
  payPeriodStart?: string | null;
  payPeriodEnd?: string | null;
  paymentDate?: string | null;
  payslipReference?: string | null;
  /** Organisation logo when one is configured. Omitted when there is none. */
  logoSrc?: string | null;
  /**
   * Annual TD1 line under PAYE. Undefined keeps the line when the snapshot
   * already carries a disclosure. False hides the text only.
   */
  showAnnualTd1Deductions?: boolean;
  /**
   * Small print under the other lines. Undefined shows all of it. Read at
   * render time, not frozen.
   */
  lineDetails?: PayslipLineDetailVisibility;
  /**
   * Software attribution outside the payslip. Undefined matches current
   * printed payslips (shown). False removes only that sibling.
   */
  showSoftwareAttribution?: boolean;
  /**
   * Spacing density. Undefined matches the current premium layout (standard).
   * Compact only tightens spacing and type. Read at render time, not frozen.
   */
  printFormat?: "standard" | "compact";
  /**
   * Existing org choice to print a stored payment date. The date is shown
   * only when this is true and `paymentDate` is already on the slip.
   */
  showPaymentDate?: boolean;
  /**
   * When true, taxable earnings are printed even if they equal gross.
   * Absent or false hides the repeated figure.
   */
  showTaxableWhenEqual?: boolean;
};

export type EmployeePayslipPreviewResult = {
  payslip: PayslipPreview;
  meta: PayslipDocumentMeta;
  statutory: PayslipStatutorySnapshot;
};

function allowanceFrequencyLabel(frequency: string): string {
  return frequency
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/**
 * Build a monthly payslip preview for an employee using statutory configs
 * effective as of the pay period end (not wall-clock "today").
 *
 * One payslip per period: earnings are split into calendar-day contract
 * segments (gaps with no contract are unpaid). Statutories run once on the
 * combined taxable total.
 */
export async function getEmployeePayslipPreview(
  employeeId: string,
  options?: EmployeePayslipPreviewOptions,
): Promise<EmployeePayslipPreviewResult | null> {
  const period = resolvePayslipPreviewPeriod(options);
  const loaded = await loadPayslipPreviewInputs([employeeId], period, options);
  const inputs = loaded.byEmployee.get(employeeId);

  if (!inputs) {
    return null;
  }

  const chosen = options?.loanChoices;
  if (chosen) {
    inputs.recurringItems = inputs.recurringItems.map((item) => {
      const choice = chosen.byItem[item.id];
      return { ...item, finalPay: choice ? { choice, lastDay: chosen.lastDay } : null };
    });
  }

  return buildEmployeePayslipPreview(inputs, loaded.shared, period, options);
}

/**
 * Batch of {@link getEmployeePayslipPreview} for one pay period: inputs load
 * with a fixed number of queries, then each payslip is assembled in memory.
 * Unknown employee ids are absent from the map.
 */
export async function getEmployeePayslipPreviews(
  employeeIds: string[],
  options?: Omit<
    EmployeePayslipPreviewOptions,
    "variableEarnings" | "variableDeductions" | "settledMonth"
  > & {
    /** Each person's own pay-run lines. */
    variableLinesByEmployee?: ReadonlyMap<string, PayslipVariableLines>;
  },
): Promise<Map<string, EmployeePayslipPreviewResult>> {
  const period = resolvePayslipPreviewPeriod(options);
  const loaded = await loadPayslipPreviewInputs(employeeIds, period, options);
  const result = new Map<string, EmployeePayslipPreviewResult>();

  for (const employeeId of employeeIds) {
    const inputs = loaded.byEmployee.get(employeeId);
    if (inputs) {
      result.set(
        employeeId,
        buildEmployeePayslipPreview(inputs, loaded.shared, period, {
          organizationName: options?.organizationName,
          hidePlannedLastDay: options?.hidePlannedLastDay,
          ...options?.variableLinesByEmployee?.get(employeeId),
        }),
      );
    }
  }

  return result;
}

/**
 * Statutory what-if support: load each employee's inputs ONCE, then assemble
 * the payslip under every bundle given (e.g. [current, draft]). Uses exactly
 * the same assembly as {@link getEmployeePayslipPreview}; nothing is saved.
 * Result `i` corresponds to `statutoryBundles[i]`.
 */
export async function getEmployeePayslipPreviewsForBundles(
  employeeIds: string[],
  options: Omit<
    EmployeePayslipPreviewOptions,
    "variableEarnings" | "variableDeductions" | "statutoryBundle"
  > & {
    statutoryBundles: Array<
      Awaited<ReturnType<typeof resolveStatutoryConfigBundle>>
    >;
    /** Per-employee pay-run lines (as a draft pay run would pass them). */
    variableLinesByEmployee?: ReadonlyMap<string, PayslipVariableLines>;
  },
): Promise<Array<Map<string, EmployeePayslipPreviewResult>>> {
  const [firstBundle] = options.statutoryBundles;
  if (!firstBundle) {
    return [];
  }
  const period = resolvePayslipPreviewPeriod(options);
  const loaded = await loadPayslipPreviewInputs(employeeIds, period, {
    statutoryBundle: firstBundle,
    organizationName: options.organizationName,
  });

  return options.statutoryBundles.map((statutoryBundle) => {
    const result = new Map<string, EmployeePayslipPreviewResult>();
    for (const employeeId of employeeIds) {
      const inputs = loaded.byEmployee.get(employeeId);
      if (!inputs) continue;
      result.set(
        employeeId,
        buildEmployeePayslipPreview(
          inputs,
          { ...loaded.shared, statutoryBundle },
          period,
          {
            organizationName: options.organizationName,
            ...options.variableLinesByEmployee?.get(employeeId),
          },
        ),
      );
    }
    return result;
  });
}

export type EmployeePayslipPreviewOptions = {
  /**
   * The employee's own view: a planned last day on a contract still running
   * is known to HR only, so it must not shorten the preview.
   */
  hidePlannedLastDay?: boolean;
  asOf?: Date;
  periodStart?: Date;
  periodEnd?: Date;
  /** Shared period bundle for batch previews (avoids N statutory lookups). */
  statutoryBundle?: Awaited<ReturnType<typeof resolveStatutoryConfigBundle>>;
  /** Shared org display name for batch previews. */
  organizationName?: string | null;
  /** The month was already paid: repeat what it settled once, pick up nothing new. */
  settledMonth?: SettledMonth;
  /** Loan choices on a final pay not approved yet, by recurring item. */
  loanChoices?: { lastDay: string; byItem: Readonly<Record<string, FinalPayLoanChoice>> };
  variableEarnings?: Array<{
    label: string;
    amount: number;
    isTaxable: boolean;
    detail?: string;
    code?: EarningCode;
  }>;
  variableDeductions?: Array<{
    label: string;
    amount: number;
    detail?: string;
    code?: DeductionCode;
  }>;
};

type PayslipVariableLines = Pick<EmployeePayslipPreviewOptions, "variableEarnings" | "variableDeductions">;

type PayslipPreviewPeriod = {
  asOf: Date;
  periodStart: Date;
  periodEnd: Date;
  statutoryAsOf: string;
  taxYear: number;
};

function resolvePayslipPreviewPeriod(
  options?: Pick<EmployeePayslipPreviewOptions, "asOf" | "periodStart" | "periodEnd">,
): PayslipPreviewPeriod {
  const asOf = options?.asOf ?? new Date();
  const periodStart =
    options?.periodStart ??
    new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), 1, 12));
  const periodEnd =
    options?.periodEnd ??
    new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 0, 12));

  // Statutory schedules follow the period being paid, not the date of recalculation.
  const statutoryAsOf = toStatutoryAsOfKey(periodEnd);
  const taxYear = taxYearFromAsOfKey(statutoryAsOf);

  return { asOf, periodStart, periodEnd, statutoryAsOf, taxYear };
}

const previewContractSelect = {
  employeeId: true,
  id: true,
  contractNumber: true,
  isCurrent: true,
  status: true,
  startDate: true,
  endDate: true,
  terminationDate: true,
  baseSalary: true,
  payBasis: true,
  standardHoursPerDay: true,
  standardHoursPerWeek: true,
  overtimePaid: true,
  salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
  jobTitle: true,
  currency: true,
  jobDescription: {
    select: { title: true },
  },
  position: {
    select: { title: true },
  },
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
} satisfies Prisma.EmploymentContractSelect;

type PayslipPreviewInputs = {
  setup: EmployeePayrollSetup;
  employeeExtras: {
    leaveRequests: Array<{
      startDate: Date;
      endDate: Date;
      requestedQuantity: { toString(): string };
      leaveType: { name: string; unit: "DAYS" | "HOURS"; category: string; chargesWeekendBetween: boolean | null; countsFullyForGratuity: boolean };
    }>;
    offboardingCases: Array<{ lastWorkingDate: Date | null; caseNumber: string | null }>;
    backPayDecisions: Array<{
      id: string;
      amount: { toString(): string } | null;
      taxableAmount: { toString(): string } | null;
      payrollPeriod: { name: string; year: number; periodEnd: Date };
    }>;
    payslips: Array<{ id: string }>;
    nisBenefitOffsets: Array<{
      id: string;
      amount: { toString(): string };
      leaveRequest: { id: string; startDate: Date; endDate: Date; leaveType: { name: string; nisBenefitTopsUp: boolean } };
    }>;
  } | null;
  contracts: Prisma.EmploymentContractGetPayload<{
    select: typeof previewContractSelect;
  }>[];
  recurringItems: RecurringItemInput[];
  postedEmployerYtdBefore: EmployeeStatutoryYtdBeforePeriod;
  openingYtd: EmployeeOpeningYtdAmounts;
  statutoryOverride: StatutoryOverrideAmounts | null;
  treatmentOverrides: Map<string, ApprovedEarningTreatmentOverride>;
  /** Approved hours for daily-paid and hourly-paid contracts (Pay engine). */
  hours: PeriodHours | null;
  /** Leave that may be paid out on the last payslip of contracts ending in the period. */
  leavePayout: Map<string, ContractLeavePayout>;
  /** Paid leave in the period of leave types that pay in steps. */
  steppedLeave: SteppedLeaveGroup[];
  /** Leave made up to full pay, by request: what earlier payslips took off, and its months with no posted payslip. */
  topUps: Map<string, { takenOff: number; missing: string[] }>;
  /** Sick days past the balance (extended sick leave). */
  extendedSick: ExtendedSickPayInputs | null;
};

type SharedPayslipPreviewInputs = {
  overtime: OvertimeVersion[];
  /** The pay rules in force at the period's end (Settings → Pay rules). */
  payRules: PayRulesVersion;
  /** Public holidays over the unpaid leave in the period, for counting leave days. */
  leaveHolidays: string[];
  statutoryBundle: Awaited<ReturnType<typeof resolveStatutoryConfigBundle>>;
  organization: Awaited<ReturnType<typeof getOrganizationProfile>> | null;
  watermarkSrc: string | null;
  logoSrc: string | null;
  showAnnualTd1Deductions: boolean;
  lineDetails: PayslipLineDetailVisibility;
  showSoftwareAttribution: boolean;
  printFormat: "standard" | "compact";
};

const iso10 = (date: Date) => date.toISOString().slice(0, 10);

async function loadPayslipPreviewInputs(
  employeeIds: string[],
  period: PayslipPreviewPeriod,
  options?: Pick<
    EmployeePayslipPreviewOptions,
    "statutoryBundle" | "organizationName"
  >,
): Promise<{
  shared: SharedPayslipPreviewInputs;
  byEmployee: Map<string, PayslipPreviewInputs>;
}> {
  const { periodStart, periodEnd, statutoryAsOf, taxYear } = period;
  const ids = [...new Set(employeeIds)];
  // Paid leave that is without pay this time (its event is paid once in so many months).
  const withoutPay = await getLeaveIdsWithoutPay(ids);

  const [
    setups,
    statutoryBundle,
    organization,
    employeeExtrasRowsRaw,
    contractRows,
    recurringItemsByEmployee,
    postedEmployerYtdByEmployee,
    openingYtdByEmployee,
    statutoryOverrideByEmployee,
    treatmentOverridesByEmployee,
    presentation,
  ] = await Promise.all([
    getEmployeePayrollSetups(ids, {
      includeStatutoryPreview: false,
      includeFinancialInstitutions: false,
      includePriorDocuments: false,
      // Must match period tax year — not “today” — so prior YTD / TD1 do not bleed.
      taxYear,
    }),
    options?.statutoryBundle
      ? Promise.resolve(options.statutoryBundle)
      : resolveStatutoryConfigBundle(statutoryAsOf),
    options?.organizationName != null
      ? Promise.resolve(null)
      : getOrganizationProfile(),
    // board-allowed: payroll pays Board members (PAYE only)
    prisma.employee.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        leaveRequests: {
          where: {
            status: leaveCountsForPayWhere(),
            OR: [{ leaveType: { isPaid: false } }, { id: { in: [...withoutPay] } }],
            startDate: { lte: periodEnd },
            endDate: { gte: periodStart },
          },
          select: {
            startDate: true,
            endDate: true,
            requestedQuantity: true,
            leaveType: { select: { name: true, unit: true, category: true, chargesWeekendBetween: true, countsFullyForGratuity: true } },
          },
        },
        // Retrenchment: an exit for redundancy whose last day is in the period.
        offboardingCases: {
          where: {
            reasonCode: "REDUNDANCY",
            status: { not: "CANCELLED" },
            lastWorkingDate: { gte: periodStart, lte: periodEnd },
          },
          select: { lastWorkingDate: true, caseNumber: true },
          take: 1,
        },
        // Back pay taxed when paid, waiting for the next regular payslip.
        backPayDecisions: {
          where: { outcome: "NEXT_PAYSLIP", paidPayRunId: null, withdrawnAt: null },
          select: { id: true, amount: true, taxableAmount: true, payrollPeriod: { select: { name: true, year: true, periodEnd: true } } },
        },
        // A month already paid is never the "next payslip": working it out
        // again (back pay, corrections) must not pick up back pay waiting.
        payslips: {
          where: {
            status: "POSTED",
            payRun: { runKind: "REGULAR" },
            payrollPeriod: { periodStart: { lte: periodEnd }, periodEnd: { gte: periodStart } },
          },
          select: { id: true },
          take: 1,
        },
        // NIS benefit paid for a leave whose type takes it off pay, once the
        // leave has ended, until a posted payslip has taken it off.
        nisBenefitOffsets: {
          where: {
            paidPayRunId: null,
            leaveRequest: { status: leaveCountsForPayWhere(), endDate: { lte: periodEnd }, leaveType: { offsetsNisBenefit: true }, id: { notIn: [...withoutPay] } },
          },
          select: { id: true, amount: true, leaveRequest: { select: { id: true, startDate: true, endDate: true, leaveType: { select: { name: true, nisBenefitTopsUp: true } } } } },
        },
      },
    }),
    prisma.employmentContract.findMany({
      where: employmentContractsOverlappingPeriodWhere(
        { in: ids },
        periodStart,
        periodEnd,
      ),
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      select: previewContractSelect,
    }),
    loadEmployeesRecurringItems(prisma, ids),
    getEmployeesStatutoryYtdBeforePeriod({
      employeeIds: ids,
      taxYear,
      periodEnd,
    }),
    getVerifiedEmployeeOpeningYtdAmountsBatch(ids, taxYear),
    getApprovedStatutoryOverridesForPeriodBatch({
      employeeIds: ids,
      periodEnd,
    }),
    getApprovedEarningTreatmentOverridesForPeriodBatch(ids, periodEnd),
    getSessionPayslipPresentation(),
  ]);

  const employeeExtrasRows = employeeExtrasRowsRaw;
  const employeeExtrasById = new Map(
    employeeExtrasRows.map((row) => [row.id, row]),
  );
  // Hours only matter for people with a daily or hourly contract.
  const hoursIds = [...new Set(contractRows.filter((row) => row.payBasis !== "SALARIED").map((row) => row.employeeId))];
  const organizationId = setups.values().next().value?.employee.organizationId ?? null;
  // Pay rules, hours and holidays are one organisation's, so everybody must belong to it.
  if ([...setups.values()].some((setup) => setup.employee.organizationId !== organizationId)) {
    throw new Error("People of different organisations can't be worked out together.");
  }
  const periodHours =
    organizationId != null
      ? await loadPeriodHours({ organizationId, employeeIds: hoursIds, periodStart, periodEnd })
      : { byEmployee: new Map<string, PeriodHours>(), overtime: [] as OvertimeVersion[] };
  const payRules = organizationId != null ? payRulesOn((await getPayRules(organizationId)).versions, iso10(periodEnd)) : PAY_RULES_DEFAULT[0]!;
  // Leave counted in working days needs the holidays it skips, over the whole of each leave.
  const unpaidLeave = employeeExtrasRows.flatMap((row) => row.leaveRequests);
  // Paid leave that pays in steps: its days are counted from the leave's (or leave year's) start.
  const steppedLeave = await loadSteppedLeave({ employeeIds: ids, periodStart, periodEnd, withoutPay });
  const topUps = await loadTopUps(employeeExtrasRows, periodStart);
  const steppedRequests = [...steppedLeave.values()].flat().flatMap((group) => group.requests);
  // Sick days past the balance: decided periods, and what posted payslips held.
  const extendedSick = await loadExtendedSickPay({ employeeIds: ids, periodStart, periodEnd });
  const holidayRanges = [
    ...(payRules.unpaidLeave !== "CALENDAR_DAYS"
      ? unpaidLeave.map((request) => ({ from: iso10(request.startDate), to: iso10(request.endDate) }))
      : []),
    ...steppedRequests.map((request) => ({ from: request.startDate, to: request.endDate })),
  ];
  const leaveHolidays =
    organizationId != null && holidayRanges.length > 0
      ? [
          ...(
            await holidayNames(
              organizationId,
              holidayRanges.reduce((min, range) => (range.from < min ? range.from : min), iso10(periodStart)),
              holidayRanges.reduce((max, range) => (range.to > max ? range.to : max), iso10(periodEnd)),
            )
          ).keys(),
        ]
      : [];
  const leavePayout = await loadLeavePayoutBalances({ contracts: contractRows, periodStart, periodEnd });
  const contractsByEmployee = new Map<string, typeof contractRows>();
  for (const row of contractRows) {
    const list = contractsByEmployee.get(row.employeeId) ?? [];
    list.push(row);
    contractsByEmployee.set(row.employeeId, list);
  }

  const byEmployee = new Map<string, PayslipPreviewInputs>();
  for (const employeeId of ids) {
    const setup = setups.get(employeeId);
    if (!setup) {
      continue;
    }
    byEmployee.set(employeeId, {
      setup,
      employeeExtras: employeeExtrasById.get(employeeId) ?? null,
      contracts: contractsByEmployee.get(employeeId) ?? [],
      recurringItems: recurringItemsByEmployee.get(employeeId) ?? [],
      postedEmployerYtdBefore: postedEmployerYtdByEmployee.get(employeeId)!,
      openingYtd: openingYtdByEmployee.get(employeeId)!,
      statutoryOverride: statutoryOverrideByEmployee.get(employeeId) ?? null,
      treatmentOverrides:
        treatmentOverridesByEmployee.get(employeeId) ?? new Map(),
      hours: periodHours.byEmployee.get(employeeId) ?? null,
      leavePayout,
      steppedLeave: steppedLeave.get(employeeId) ?? [],
      topUps,
      extendedSick: extendedSick.get(employeeId) ?? null,
    });
  }

  return {
    shared: {
      overtime: periodHours.overtime,
      payRules,
      leaveHolidays,
      statutoryBundle,
      organization,
      watermarkSrc: presentation.watermarkSrc,
      logoSrc: presentation.logoSrc,
      showAnnualTd1Deductions: presentation.showAnnualTd1Deductions,
      lineDetails: presentation.lineDetails,
      showSoftwareAttribution: presentation.showSoftwareAttribution,
      printFormat: presentation.printFormat,
    },
    byEmployee,
  };
}

/** For NIS benefits that make leave up to full pay: what the posted payslips of the leave's earlier months took off. */
async function loadTopUps(
  people: ReadonlyArray<{ id: string; nisBenefitOffsets: ReadonlyArray<{ leaveRequest: { id: string; startDate: Date; endDate: Date; leaveType: { name: string; nisBenefitTopsUp: boolean } } }> }>,
  periodStart: Date,
): Promise<Map<string, { takenOff: number; missing: string[] }>> {
  const result = new Map<string, { takenOff: number; missing: string[] }>();
  const leaves = people.flatMap((person) => person.nisBenefitOffsets.filter((offset) => offset.leaveRequest.leaveType.nisBenefitTopsUp).map((offset) => ({ employeeId: person.id, ...offset.leaveRequest })));
  if (leaves.length === 0) return result;
  const slips = await prisma.payslip.findMany({
    where: {
      employeeId: { in: [...new Set(leaves.map((leave) => leave.employeeId))] },
      status: "POSTED",
      payRun: { runKind: "REGULAR" },
      payrollPeriod: { periodEnd: { gte: new Date(Math.min(...leaves.map((leave) => leave.startDate.getTime()))), lt: periodStart } },
    },
    select: { employeeId: true, snapshot: true, payrollPeriod: { select: { periodStart: true, periodEnd: true } } },
  });
  for (const leave of leaves) {
    const own = slips.filter((slip) => slip.employeeId === leave.employeeId && slip.payrollPeriod.periodStart <= leave.endDate && slip.payrollPeriod.periodEnd >= leave.startDate);
    const missing: string[] = [];
    for (let month = new Date(Date.UTC(leave.startDate.getUTCFullYear(), leave.startDate.getUTCMonth(), 1)); month < periodStart && month <= leave.endDate; month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1))) {
      const key = iso10(month).slice(0, 7);
      if (!own.some((slip) => iso10(slip.payrollPeriod.periodStart).slice(0, 7) === key)) missing.push(key);
    }
    result.set(leave.id, { takenOff: roundToCents(own.reduce((sum, slip) => sum + takenOffForLeave(parsePayslipSnapshot(slip.snapshot)?.payslip, { id: leave.id, leaveTypeName: leave.leaveType.name }), 0)), missing });
  }
  return result;
}

function buildEmployeePayslipPreview(
  inputs: PayslipPreviewInputs,
  shared: SharedPayslipPreviewInputs,
  period: PayslipPreviewPeriod,
  options?: Pick<
    EmployeePayslipPreviewOptions,
    "organizationName" | "variableEarnings" | "variableDeductions" | "hidePlannedLastDay" | "settledMonth"
  >,
): EmployeePayslipPreviewResult {
  const { asOf, periodStart, periodEnd, taxYear } = period;
  const {
    setup,
    employeeExtras,
    contracts,
    recurringItems,
    postedEmployerYtdBefore,
    openingYtd,
    statutoryOverride,
    treatmentOverrides,
    hours,
    leavePayout,
    steppedLeave,
    topUps,
  } = inputs;
  const settled = options?.settledMonth;
  // Sick days the posted payslip settled come back as its own lines.
  const extendedSick = settled?.sickCarried ? null : inputs.extendedSick;
  const {
    statutoryBundle,
    organization,
    watermarkSrc,
    logoSrc,
    showAnnualTd1Deductions,
    lineDetails,
    showSoftwareAttribution,
    printFormat,
  } = shared;

  // Opening YTD (same employer / go-live) folds into current-employer bucket —
  // never into prior-employer totals.
  const currentEmployerYtdBefore = {
    taxableEarnings:
      postedEmployerYtdBefore.taxableEarnings + openingYtd.taxableIncomeYtd,
    paye: postedEmployerYtdBefore.paye + openingYtd.payeDeductedYtd,
    nisEmployee:
      postedEmployerYtdBefore.nisEmployee + openingYtd.nisEmployeeYtd,
    healthSurcharge:
      postedEmployerYtdBefore.healthSurcharge + openingYtd.healthSurchargeYtd,
    periodCount: postedEmployerYtdBefore.periodCount,
  };

  const nisClasses = statutoryBundle.nisClasses;
  const payeConfigRecord = statutoryBundle.paye;
  const healthConfig = statutoryBundle.health;

  const resolvedTax = resolveEmployeeTaxPayeInputs({
    taxYear,
    taxProfile: setup.taxProfile.id
      ? {
          taxCalculationMethod: setup.taxProfile.taxCalculationMethod,
          taxProfileStatus: setup.taxProfile.taxProfileStatus ?? "ACTIVE",
          personalAllowance:
            setup.taxProfile.personalAllowance != null
              ? Number(setup.taxProfile.personalAllowance)
              : null,
          personalAllowanceSource: setup.taxProfile.personalAllowanceSource,
          td1OtherApprovedAnnual:
            setup.taxProfile.td1OtherApprovedAnnual != null
              ? Number(setup.taxProfile.td1OtherApprovedAnnual)
              : null,
          cumulativeCalculationEnabled:
            setup.taxProfile.cumulativeCalculationEnabled,
          previousEmploymentStatus: setup.taxProfile.previousEmploymentStatus,
          previousEmploymentDeclared:
            setup.taxProfile.previousEmploymentDeclared,
          previousEmploymentVerified:
            setup.taxProfile.previousEmploymentVerified,
          otherEmolumentIncomeStatus:
            setup.taxProfile.otherEmolumentIncomeStatus,
          birDirectionPresent: setup.taxProfile.birDirectionPresent,
          birDirectionReference: setup.taxProfile.birDirectionReference,
        }
      : null,
    priorEmployment: {
      // Applied calc uses verified totals only (hard gate).
      taxableIncomeYtd: setup.priorEmployment.verifiedTotals.taxableIncomeYtd,
      payeDeductedYtd: setup.priorEmployment.verifiedTotals.payeDeductedYtd,
      nisEmployeeYtd: setup.priorEmployment.verifiedTotals.nisEmployeeYtd,
      nisEmployerYtd: 0,
      healthSurchargeYtd: setup.priorEmployment.verifiedTotals.healthSurchargeYtd,
      otherApprovedDeductionsYtd:
        setup.priorEmployment.verifiedTotals.otherApprovedDeductionsYtd,
      // Exception / display counts still reflect all ACTIVE records.
      recordCount: setup.priorEmployment.totals.recordCount,
      verifiedCount: setup.priorEmployment.totals.verifiedCount,
      allVerified: setup.priorEmployment.totals.allVerified,
    },
  });

  const payeConfig =
    payeConfigRecord != null ? toPayeConfigInput(payeConfigRecord) : null;

  // A loan's balance fell when the month was posted, so a posted month
  // repeats what each balance-tracked item took then.
  const recurringLines = [
    ...applyRecurringItemsForPeriod(
      settled ? recurringItems.filter((item) => item.remainingBalance == null) : recurringItems,
      periodStart,
      periodEnd,
      treatmentOverrides,
    ),
    ...(settled ? settledRecurringLines(recurringItems, settled) : []),
  ];
  const recurringEarnings = recurringLines
    .filter((line) => line.kind === "EARNING")
    .map((line) => ({
      label: line.label,
      amount: line.amount,
      isTaxable: line.isTaxable,
      detail: line.detail,
      code: "RECURRING_EARNING" as const,
    }));
  const recurringDeductions = recurringLines
    .filter((line) => line.kind === "DEDUCTION")
    .map((line) => ({
      label: line.label,
      amount: line.amount,
      detail: line.detail,
      code: "RECURRING_DEDUCTION" as const,
      recurringItemId: line.recurringItemId,
    }));

  const coverage = resolveContractPaySegments({
    partMonth: shared.payRules.partMonth,
    periodStart,
    periodEnd,
    employeeHireDate: setup.employee.hireDate
      ? new Date(`${setup.employee.hireDate}T12:00:00.000Z`)
      : null,
    employeeTerminationDate: setup.employee.terminationDate
      ? new Date(`${setup.employee.terminationDate}T12:00:00.000Z`)
      : null,
    contracts: contracts.map((contract) => {
      const displayTitle =
        contract.jobDescription?.title?.trim() ||
        contract.position?.title?.trim() ||
        contract.jobTitle;
      return {
        id: contract.id,
        contractNumber: contract.contractNumber,
        isCurrent: contract.isCurrent,
        status: contract.status,
        startDate: contract.startDate,
        endDate: contract.endDate,
        terminationDate:
          options?.hidePlannedLastDay && contract.status === "ACTIVE" ? null : contract.terminationDate,
        baseSalary: contract.baseSalary == null ? null : Number(contract.baseSalary.toString()),
        salarySteps: toSalarySteps(contract.salarySteps),
        jobTitle: displayTitle,
        currency: contract.currency,
        allowances: contract.allowances.map((allowance) => ({
          label: allowance.category.name,
          amount: Number(allowance.amount.toString()),
          frequency: allowanceFrequencyLabel(allowance.frequency),
          isTaxable: allowance.isTaxable,
          treatment: resolveContractAllowanceTreatment({
            contractIsTaxable: allowance.isTaxable,
            asOf: periodEnd.toISOString().slice(0, 10),
            category: storedTreatmentFromFields(allowance.category),
          }),
        })),
      };
    }),
  });

  const earnings: PayslipEarningInput[] = [];

  // Daily-paid and hourly-paid contracts are paid from approved hours, not
  // a monthly salary (Pay engine).
  const contractById = new Map(contracts.map((contract) => [contract.id, contract]));
  const hoursSegments: HoursSegment[] = [];

  for (const segment of coverage.segments) {
    const prorated = prorateContractSegment(segment);
    const salaryAmount = prorated.baseSalary;
    const segmentContract = contractById.get(segment.contractId);
    const byTime = segmentContract != null && segmentContract.payBasis !== "SALARIED";
    if (byTime && !segment.salaryUnknown) {
      hoursSegments.push({
        startDate: segment.startDate,
        endDate: segment.endDate,
        basis: segmentContract.payBasis as HoursSegment["basis"],
        rate: segment.baseSalary,
        hoursPerDay: segmentContract.standardHoursPerDay == null ? null : Number(segmentContract.standardHoursPerDay.toString()),
        jobTitle: segment.jobTitle,
        overtimePaid: segmentContract.overtimePaid,
      });
    }
    if (!segment.salaryUnknown && !byTime) earnings.push({
      label: formatContractPeriodSalaryLabel({
        jobTitle: segment.jobTitle,
      }),
      amount: salaryAmount,
      frequency: "Monthly",
      isTaxable: true,
      source: "CONTRACT_SALARY",
      detail: formatContractPeriodSalaryDetail({
        startDate: segment.startDate,
        endDate: segment.endDate,
        days: segment.days,
        periodDays: coverage.periodDays,
        monthlyRate: segment.baseSalary,
        counted: segment.counted,
        countedOf: segment.countedOf,
        countUnit: segment.countUnit,
      }),
    });

    for (const allowance of prorated.allowances) {
      earnings.push({
        label: allowance.label,
        // Already the pro-rated monthly-period amount.
        amount: allowance.proratedAmount,
        frequency: "Monthly",
        isTaxable: allowance.isTaxable,
        treatment: allowance.treatment,
        source: "CONTRACT_ALLOWANCE",
        detail: formatContractPeriodSalaryDetail({
          startDate: segment.startDate,
          endDate: segment.endDate,
          days: segment.days,
          periodDays: coverage.periodDays,
          monthlyRate: allowance.monthlyAmount,
          counted: segment.counted,
          countedOf: segment.countedOf,
          countUnit: segment.countUnit,
        }),
      });
    }
  }

  // Unused leave paid out on the last payslip of a contract, when it would
  // otherwise be lost (leave types marked to pay it out).
  for (const contract of contracts) {
    const payout = leavePayout.get(contract.id);
    if (!payout) continue;
    const terminationDate = options?.hidePlannedLastDay && contract.status === "ACTIVE" ? null : contract.terminationDate;
    const last = terminationDate ?? contract.endDate;
    if (!last || last < periodStart || last > periodEnd) continue;
    const lastDay = iso10(last);
    const segment = [...coverage.segments].reverse().find((row) => row.contractId === contract.id);
    if (!segment || segment.salaryUnknown) continue;
    const hoursPerWeek = contract.standardHoursPerWeek == null ? null : Number(contract.standardHoursPerWeek.toString());
    const hoursPerDay = contractDayHours({
      hoursPerDay: contract.standardHoursPerDay == null ? null : Number(contract.standardHoursPerDay.toString()),
      hoursPerWeek,
    });
    const hourlyRate = leavePayoutHourlyRate({
      payBasis: contract.payBasis as "SALARIED" | "DAILY" | "HOURLY",
      rate: segment.baseSalary,
      hoursPerDay,
      hoursPerWeek,
      rules: shared.payRules,
      month: lastDay,
    });
    for (const balance of payout.candidates) {
      if (balance.cycleStart > lastDay || balance.cycleEnd < lastDay) continue;
      if (payout.followedByAnother && !leaveIsLostAtContractEnd(balance.leaveYearBasis)) continue;
      // Already paid stays paid; otherwise the days are in the renewal.
      if (balance.goesIntoRenewal && balance.paidQuantity == null) continue;
      const { quantity } = leavePayoutQuantity(balance, lastDay);
      if (quantity <= 0) continue;
      const { amount, detail } = leavePayoutAmount({
        leaveTypeName: balance.leaveTypeName,
        quantity,
        unit: balance.unit,
        hourlyRate,
        hoursPerDay,
      });
      if (amount <= 0) continue;
      earnings.push({
        label: LEAVE_PAYOUT_LABEL,
        amount,
        frequency: "Monthly",
        isTaxable: true,
        source: "VARIABLE_EARNING",
        code: "OTHER_EARNING",
        detail,
        leavePayout: { balanceId: balance.balanceId, quantity, unit: balance.unit },
      });
    }
  }

  // Back pay taxed when paid: months settled on the next regular payslip.
  const monthAlreadyPaid = settled != null || (employeeExtras?.payslips.length ?? 0) > 0;
  for (const line of backPayLines(
    (monthAlreadyPaid ? [] : (employeeExtras?.backPayDecisions ?? [])).map((decision) => ({
      decisionId: decision.id,
      periodName: decision.payrollPeriod.name,
      periodEnd: iso10(decision.payrollPeriod.periodEnd),
      year: decision.payrollPeriod.year,
      amount: Number(decision.amount?.toString() ?? 0),
      taxable: Number(decision.taxableAmount?.toString() ?? decision.amount?.toString() ?? 0),
    })),
    { periodStart: iso10(periodStart), year: Number(iso10(periodStart).slice(0, 4)) },
  )) {
    earnings.push({
      label: line.label,
      amount: line.amount,
      frequency: "Monthly",
      isTaxable: line.isTaxable,
      source: "VARIABLE_EARNING",
      code: "OTHER_EARNING",
      detail: line.detail,
      backPay: { decisionId: line.decisionId },
    });
  }

  // NIS benefit (sickness, maternity) paid for a leave: taken off once, on
  // the next regular payslip after the leave ends, before or after tax as
  // unpaid leave is (Pay rules).
  const nisBenefitLines = (monthAlreadyPaid ? [] : (employeeExtras?.nisBenefitOffsets ?? []).filter((offset) => !offset.leaveRequest.leaveType.nisBenefitTopsUp)).map((offset) => ({
    label: nisBenefitLabel(offset.leaveRequest.leaveType.name),
    amount: roundToCents(Number(offset.amount.toString())),
    detail: nisBenefitDetail(iso10(offset.leaveRequest.startDate), iso10(offset.leaveRequest.endDate)),
    nisBenefit: { offsetId: offset.id },
  })).filter((line) => line.amount > 0);

  // Severance on retrenchment (Pay rules), on the payslip with the last working day.
  let severanceNote: string | null = null;
  const retrenchment = employeeExtras?.offboardingCases[0];
  if (retrenchment?.lastWorkingDate) {
    const lastDay = iso10(retrenchment.lastWorkingDate);
    const segment = coverage.segments.find((row) => row.startDate <= lastDay && row.endDate >= lastDay) ?? coverage.segments.at(-1);
    const contract = contracts.find((row) => row.id === segment?.contractId);
    if (segment && contract && !segment.salaryUnknown) {
      const firstContract = contracts.reduce((min, row) => (row.startDate < min ? row.startDate : min), contract.startDate);
      const serviceStart = setup.employee.hireDate ?? iso10(firstContract);
      const hoursPerWeek = contract.standardHoursPerWeek == null ? null : Number(contract.standardHoursPerWeek.toString());
      const hoursPerDay = contract.standardHoursPerDay == null ? null : Number(contract.standardHoursPerDay.toString());
      const pay =
        contract.payBasis === "SALARIED"
          ? ({ kind: "MONTHLY", monthly: segment.baseSalary } as const)
          : contract.payBasis === "DAILY"
            ? ({ kind: "WEEKLY", weekly: segment.baseSalary * (hoursPerWeek && hoursPerDay ? hoursPerWeek / hoursPerDay : 5) } as const)
            : ({ kind: "WEEKLY", weekly: segment.baseSalary * (hoursPerWeek && hoursPerWeek > 0 ? hoursPerWeek : 40) } as const);
      const result = severancePay({ rule: shared.payRules.severance, serviceStart, lastDay, pay });
      if (result.amount > 0) {
        earnings.push({
          label: SEVERANCE_LABEL,
          amount: result.amount,
          frequency: "Monthly",
          isTaxable: shared.payRules.severance.taxed,
          source: "VARIABLE_EARNING",
          code: "OTHER_EARNING",
          detail: `${result.years} years' service: ${result.detail}${shared.payRules.severance.taxed ? "" : " · not taxed"}`,
        });
      } else if (result.reason) {
        severanceNote = `No severance for the redundancy exit${retrenchment.caseNumber ? ` ${retrenchment.caseNumber}` : ""}: ${result.reason}`;
      }
    }
  }

  let hoursProblem: string | null = null;
  const hoursWarnings: string[] = [];
  if (hoursSegments.length > 0) {
    if (hours?.status !== "APPROVED") {
      hoursProblem = hoursNotApprovedReason(hours?.periodKey ?? monthPeriodKey(periodStart));
    } else {
      const paid = hoursPay({
        days: hours.days,
        contextDays: hours.contextDays,
        segments: hoursSegments,
        overtime: shared.overtime,
        leave: hours.leave,
        holidays: hours.holidays,
        leaveDayHours: hours.leaveDayHours,
      });
      hoursWarnings.push(...paid.warnings);
      for (const line of paid.earnings) {
        earnings.push({
          label: line.label,
          amount: line.amount,
          frequency: "Monthly",
          isTaxable: true,
          source: line.code === "BASE_SALARY" ? "CONTRACT_SALARY" : "VARIABLE_EARNING",
          code: line.code,
          detail: line.detail,
        });
      }
      if (paid.unpaidDays.length > 0) {
        hoursWarnings.push(
          `Hours on ${paid.unpaidDays.map((day) => formatDisplayDate(day)).join(", ")} are not paid: no daily or hourly contract covers ${paid.unpaidDays.length === 1 ? "that day" : "those days"}.`,
        );
      }
    }
  }
  // Unpaid leave is not deducted from daily or hourly pay: those days simply have no hours.
  const allByTime = hoursSegments.length > 0 && hoursSegments.length === coverage.segments.length;

  const unpaidLeaveDailyRateBase =
    coverage.segments.find((segment) =>
      contracts.some(
        (contract) =>
          contract.id === segment.contractId &&
          contract.isCurrent &&
          contract.status === "ACTIVE",
      ),
    )?.baseSalary ??
    coverage.segments[coverage.segments.length - 1]?.baseSalary ??
    (setup.currentContract
      ? Number(setup.currentContract.baseSalary)
      : 0);

  // A salary that changed from a day: leave costs what that day was paid at.
  const changesMidContract = contracts.some((contract) => contract.salarySteps.length > 1);
  const unpaidLeaveRate = (leaveStart: Date) => {
    if (!changesMidContract) return unpaidLeaveDailyRateBase;
    const day = (leaveStart < periodStart ? periodStart : leaveStart).toISOString().slice(0, 10);
    return coverage.segments.find((segment) => segment.startDate <= day && segment.endDate >= day)?.baseSalary ?? unpaidLeaveDailyRateBase;
  };

  const rules = shared.payRules;
  const periodFrom = iso10(periodStart);
  const periodTo = iso10(periodEnd);
  const segmentOn = (leaveStart: Date) => {
    const day = iso10(leaveStart < periodStart ? periodStart : leaveStart);
    return coverage.segments.find((segment) => segment.startDate <= day && segment.endDate >= day) ?? coverage.segments.at(-1) ?? null;
  };
  // The month's pay that unpaid leave comes off: base salary, and the allowances when the pay rules say so.
  const monthlyForLeave = (leaveStart: Date) => {
    const base = unpaidLeaveRate(leaveStart);
    if (!rules.unpaidLeaveAllowances) return base;
    const allowances = segmentOn(leaveStart)?.allowances ?? [];
    return base + allowances.reduce((sum, allowance) => sum + toMonthlyPeriodAmount(allowance.amount, allowance.frequency), 0);
  };
  const hoursPerWeekOn = (leaveStart: Date) => {
    const contract = contracts.find((row) => row.id === segmentOn(leaveStart)?.contractId);
    const hours = contract?.standardHoursPerWeek == null ? null : Number(contract.standardHoursPerWeek.toString());
    return hours && hours > 0 ? hours : 40;
  };
  const withAllowances = rules.unpaidLeaveAllowances ? " (salary and allowances)" : "";

  const unpaidLeaveDeductions = allByTime
    ? []
    : employeeExtras?.leaveRequests.map((request) => {
      const label = `Unpaid leave — ${request.leaveType.name}`;
      const leaveCut = request.leaveType.countsFullyForGratuity ? { leaveCut: { countsForGratuity: true } } : {};
      if (rules.unpaidLeave === "CALENDAR_DAYS") {
        const days = calculateCalendarOverlapDays({
          periodStart,
          periodEnd,
          startDate: request.startDate,
          endDate: request.endDate,
        });
        const dailyRate = coverage.periodDays > 0 ? monthlyForLeave(request.startDate) / coverage.periodDays : 0;
        return {
          label,
          code: "UNPAID_LEAVE" as const,
          ...leaveCut,
          amount: roundToCents(days * dailyRate),
          detail: `${days} calendar day${days === 1 ? "" : "s"} overlapping period${withAllowances}`,
        };
      }
      // Working days or hours: the days leave charges (Monday to Friday, not holidays; half days count half).
      const charged = paidLeaveDays(
        [
          {
            startDate: iso10(request.startDate),
            endDate: iso10(request.endDate),
            quantity: Number(request.requestedQuantity.toString()),
            unit: request.leaveType.unit,
            name: request.leaveType.name,
            category: request.leaveType.category,
            chargesWeekendBetween: request.leaveType.chargesWeekendBetween,
          },
        ],
        shared.leaveHolidays,
        periodFrom,
        periodTo,
      );
      const hoursPerDay = hoursPerWeekOn(request.startDate) / 5;
      const days = charged.reduce((sum, day) => sum + (day.days ?? (day.hours ?? 0) / hoursPerDay), 0);
      const shown = Math.round(days * 100) / 100;
      const monthly = monthlyForLeave(request.startDate);
      if (rules.unpaidLeave === "WORKING_DAYS") {
        const workingDays = weekdaysBetween(periodFrom, periodTo);
        return {
          label,
          code: "UNPAID_LEAVE" as const,
          ...leaveCut,
          amount: workingDays > 0 ? roundToCents((monthly * days) / workingDays) : 0,
          detail: `${shown} of ${workingDays} working day${workingDays === 1 ? "" : "s"}${withAllowances}`,
        };
      }
      const hourly = salariedHourlyRate({ monthly, hoursPerWeek: hoursPerWeekOn(request.startDate), rules, month: periodTo });
      return {
        label,
        code: "UNPAID_LEAVE" as const,
        ...leaveCut,
        amount: roundToCents(hourly * hoursPerDay * days),
        detail: `${shown} day${shown === 1 ? "" : "s"} × ${Math.round(hoursPerDay * 100) / 100} h × ${hourly.toFixed(2)} an hour${withAllowances}`,
      };
    }) ?? [];

  // Paid leave that pays in steps: the part of each day not paid comes off,
  // valued the way unpaid leave is (Pay rules).
  const steppedLeaveDeductions = allByTime
    ? []
    : steppedLeave.flatMap((group) => {
        const firstRequest = group.requests.find((row) => row.endDate >= periodFrom) ?? group.requests[0]!;
        const leaveStart = new Date(`${(firstRequest.startDate > periodFrom ? firstRequest.startDate : periodFrom)}T12:00:00.000Z`);
        const hoursPerDay = hoursPerWeekOn(leaveStart) / 5;
        const working = paidLeaveDays(group.requests, shared.leaveHolidays, group.countFrom, periodTo).map((day) => ({
          date: day.date,
          weight: day.days ?? (day.hours ?? 0) / hoursPerDay,
        }));
        // Steps in calendar days: weekends and holidays use up a step too. What
        // each day is worth still follows the pay rules for unpaid leave.
        const counted =
          group.steps.dayUnit !== "CALENDAR"
            ? working
            : group.requests.flatMap((request) =>
                calendarDates(request.startDate, request.endDate < periodTo ? request.endDate : periodTo).map((date) => ({
                  date,
                  weight: 1,
                  pay: rules.unpaidLeave === "CALENDAR_DAYS" ? Math.min(1, request.quantity) : (working.find((day) => day.date === date)?.weight ?? 0),
                })),
              );
        const pay = leavePayInPeriod({ steps: group.steps, days: counted, from: periodFrom });
        if (pay.unpaidDays <= 0) return [];
        const monthly = monthlyForLeave(leaveStart);
        let amount = 0;
        if (rules.unpaidLeave === "CALENDAR_DAYS") {
          amount = coverage.periodDays > 0 ? (monthly / coverage.periodDays) * pay.unpaidDays : 0;
        } else if (rules.unpaidLeave === "WORKING_DAYS") {
          const workingDays = weekdaysBetween(periodFrom, periodTo);
          amount = workingDays > 0 ? (monthly * pay.unpaidDays) / workingDays : 0;
        } else {
          const hourly = salariedHourlyRate({ monthly, hoursPerWeek: hoursPerWeekOn(leaveStart), rules, month: periodTo });
          amount = hourly * hoursPerDay * pay.unpaidDays;
        }
        const parts = pay.parts.map((part) => `${part.days} day${part.days === 1 ? "" : "s"} at ${part.percent}%`).join(", ");
        const span = group.steps.count === "LEAVE_YEAR" ? "this leave year" : "this leave";
        return [
          {
            label: `${group.leaveTypeName} at reduced pay`,
            code: "UNPAID_LEAVE" as const,
            amount: roundToCents(amount),
            detail: `Days ${pay.firstDay}–${Math.ceil(pay.lastDay)} of ${span}: ${parts} (${pay.unpaidDays} day${pay.unpaidDays === 1 ? "" : "s"} not paid)${withAllowances}`,
            ...(group.leaveRequestId || group.countsForGratuity
              ? { leaveCut: { ...(group.leaveRequestId ? { leaveRequestId: group.leaveRequestId } : {}), ...(group.countsForGratuity ? { countsForGratuity: true } : {}) } }
              : {}),
          },
        ];
      });

  // Sick days past the balance (extended sick leave): held in full until
  // decided, then the part the pay class does not pay. Days held on posted
  // payslips and decided since are paid back (taxed when paid) or recovered.
  // Each day's share is recorded when the run posts (SickPayCharge).
  const sickDayValue = (date: string) => {
    const day = new Date(`${date}T12:00:00.000Z`);
    const monthly = monthlyForLeave(day);
    if (rules.unpaidLeave === "CALENDAR_DAYS") return coverage.periodDays > 0 ? monthly / coverage.periodDays : 0;
    if (rules.unpaidLeave === "WORKING_DAYS") {
      const workingDays = weekdaysBetween(periodFrom, periodTo);
      return workingDays > 0 ? monthly / workingDays : 0;
    }
    const hourly = salariedHourlyRate({ monthly, hoursPerWeek: hoursPerWeekOn(day), rules, month: periodTo });
    return (hourly * hoursPerWeekOn(day)) / 5;
  };
  const sickLines = allByTime || !extendedSick ? [] : extendedSickLines({ days: extendedSick.days, decisionOn: extendedSick.decisionOn, dayValueOn: sickDayValue, suffix: withAllowances });
  const sickSettled = allByTime || !extendedSick || monthAlreadyPaid ? { backPay: null, recovery: null } : settleHeldDays({ held: extendedSick.held, targetOf: extendedSick.targetOf });
  const sickPayDays: SickPayDay[] = [...sickLines.flatMap((line) => line.days), ...(sickSettled.backPay?.days ?? []), ...(sickSettled.recovery?.days ?? [])];
  if (sickSettled.backPay) {
    earnings.push({ label: sickSettled.backPay.label, amount: sickSettled.backPay.amount, frequency: "Monthly", isTaxable: true, source: "VARIABLE_EARNING", code: "OTHER_EARNING", detail: `${sickSettled.backPay.detail} · taxed when paid` });
  }
  const extendedSickLeaveLines = [...sickLines, ...(sickSettled.recovery ? [sickSettled.recovery] : [])]
    .filter((line) => line.amount > 0)
    .map((line) => ({ label: line.label, amount: line.amount, detail: line.detail, code: "UNPAID_LEAVE" as const }));

  // Pay rules: unpaid leave and leave at reduced pay come off before tax (a
  // minus line under earnings, so PAYE, NIS and Health Surcharge are on what
  // is paid) or after it (a deduction, as before v0.165.0).
  const leaveLines: Array<{ label: string; amount: number; detail: string; code?: "UNPAID_LEAVE"; nisBenefit?: { offsetId: string }; leaveCut?: LeaveCutMark }> = [
    ...unpaidLeaveDeductions,
    ...steppedLeaveDeductions,
    ...extendedSickLeaveLines,
    ...nisBenefitLines,
  ];
  const leaveBeforeTax = rules.unpaidLeaveTax !== "AFTER_TAX";
  const leaveEarnings = leaveBeforeTax
    ? leaveLines.map((line) => ({
        label: line.label,
        amount: -line.amount,
        frequency: "Monthly",
        isTaxable: true,
        source: "VARIABLE_EARNING" as const,
        detail: line.detail,
        code: "UNPAID_LEAVE" as const,
        ...(line.nisBenefit ? { nisBenefit: line.nisBenefit } : {}),
        ...(line.leaveCut ? { leaveCut: line.leaveCut } : {}),
      }))
    : [];

  // Leave made up to full pay (leave type): once it has ended and the NIS
  // benefit is recorded, what the steps took off beyond the benefit is paid.
  const topUpWarnings: string[] = [];
  for (const offset of monthAlreadyPaid ? [] : (employeeExtras?.nisBenefitOffsets ?? [])) {
    const { leaveRequest } = offset;
    if (!leaveRequest.leaveType.nisBenefitTopsUp) continue;
    const before = topUps.get(leaveRequest.id) ?? { takenOff: 0, missing: [] };
    const notPaid = roundToCents(before.takenOff + takenOffForLeave({ deductions: steppedLeaveDeductions.filter((line) => line.leaveCut?.leaveRequestId === leaveRequest.id) }, { id: leaveRequest.id, leaveTypeName: leaveRequest.leaveType.name }));
    const benefit = roundToCents(Number(offset.amount.toString()));
    if (before.missing.length > 0) {
      topUpWarnings.push(`${leaveRequest.leaveType.name}: no posted payslip here for ${before.missing.join(", ")}, so what those months took off is not in the amount that makes it up to full pay. Check it by hand.`);
    }
    const amount = nisTopUpAmount(notPaid, benefit);
    if (amount <= 0) continue;
    earnings.push({
      label: nisTopUpLabel(leaveRequest.leaveType.name),
      amount,
      frequency: "Monthly",
      // The leave came off before tax, so this is taxed; after tax, tax was already paid on it.
      isTaxable: leaveBeforeTax,
      source: "VARIABLE_EARNING",
      code: "OTHER_EARNING",
      detail: `${notPaid.toFixed(2)} not paid during the leave, less ${benefit.toFixed(2)} paid by NIS`,
      nisBenefit: { offsetId: offset.id },
    });
  }

  const primarySegment =
    coverage.segments.find((segment) =>
      contracts.some(
        (contract) =>
          contract.id === segment.contractId &&
          contract.isCurrent &&
          contract.status === "ACTIVE",
      ),
    ) ?? coverage.segments[coverage.segments.length - 1];

  const coverageSoftWarnings = [
    ...(severanceNote ? [severanceNote] : []),
    ...topUpWarnings,
    ...(coverage.unpaidGapDays > 0
      ? [
          `${coverage.unpaidGapDays} unpaid calendar day${coverage.unpaidGapDays === 1 ? "" : "s"} with no contract coverage in this period.`,
        ]
      : []),
    ...(coverage.segments.length > 1
      ? [
          `Pay is split across ${coverage.segments.length} contract segments in this period.`,
        ]
      : []),
  ];

  const salaryUnknown = coverage.segments.filter((segment) => segment.salaryUnknown);

  const readiness =
    salaryUnknown.length > 0
      ? {
          isReady: false,
          blockingIssues: [
            ...setup.readiness.blockingIssues.filter((issue) => issue !== SALARY_UNKNOWN),
            ...salaryUnknown.map(
              (segment) =>
                `Salary not known for ${formatDisplayDate(segment.startDate)} to ${formatDisplayDate(segment.endDate)}.`,
            ),
          ],
          softWarnings: [
            ...(setup.readiness.softWarnings ?? []),
            ...coverageSoftWarnings,
          ],
        }
      : coverage.segments.length === 0
      ? {
          isReady: false,
          blockingIssues: [
            ...setup.readiness.blockingIssues,
            coverage.detail ??
              "No contract covers this pay period — earnings are zero.",
          ],
          softWarnings: [
            ...(setup.readiness.softWarnings ?? []),
            ...coverageSoftWarnings,
          ],
        }
      : {
          ...setup.readiness,
          softWarnings: [
            ...(setup.readiness.softWarnings ?? []),
            ...coverageSoftWarnings,
          ],
        };

  const readinessWithHours = hoursProblem
    ? {
        ...readiness,
        isReady: false,
        blockingIssues: [...readiness.blockingIssues, hoursProblem],
        softWarnings: [...(readiness.softWarnings ?? []), ...hoursWarnings],
      }
    : hoursWarnings.length > 0
      ? { ...readiness, softWarnings: [...(readiness.softWarnings ?? []), ...hoursWarnings] }
      : readiness;

  const payslip = assemblePayslipPreview({
    ...(sickPayDays.length > 0 ? { sickPay: sickPayDays } : {}),
    employee: {
      id: setup.employee.id,
      employeeNumber: setup.employee.employeeNumber,
      displayName: setup.employee.displayName,
      dateOfBirth: setup.employee.dateOfBirth,
      nisNumber: setup.statutoryNumbers.nisNumber,
      birNumber: setup.statutoryNumbers.birNumber,
    },
    currency:
      primarySegment?.currency ??
      setup.currentContract?.currency ??
      setup.payElements[0]?.currency ??
      "TTD",
    payFrequency: setup.profile?.payFrequency ?? "MONTHLY",
    paymentMethod: setup.profile?.paymentMethod ?? "BANK_TRANSFER",
    asOf,
    periodStart,
    periodEnd,
    contributionCoverageRanges: coverage.segments.map((segment) => ({
      startDate: segment.startDate,
      endDate: segment.endDate,
    })),
    nisCoverageSegments: coverage.segments.map((segment) => ({
      startDate: segment.startDate,
      endDate: segment.endDate,
      taxableEarnings: nisAssessableEarningsForContractSegment(segment),
    })),
    earnings: earnings.concat(
      recurringEarnings.map((line) => ({
        label: line.label,
        amount: line.amount,
        frequency: "Monthly",
        isTaxable: line.isTaxable,
        source: "VARIABLE_EARNING" as const,
        detail: line.detail,
        code: line.code,
      })),
      (options?.variableEarnings ?? []).map((line) => ({
        label: line.label,
        amount: line.amount,
        frequency: "Monthly",
        isTaxable: line.isTaxable,
        source: "VARIABLE_EARNING" as const,
        detail: line.detail,
        code: line.code,
      })),
      leaveEarnings,
    ),
    deductions: [
      ...(leaveBeforeTax ? [] : leaveLines.map((line) => ({ ...line, code: "UNPAID_LEAVE" as const }))),
      ...recurringDeductions,
      ...(options?.variableDeductions ?? []),
    ],
    bankAccounts: setup.bankAccounts.map((account) => ({
      bankName: account.bankName,
      accountNumber: account.accountNumber,
      amount: account.amount != null ? Number(account.amount) : null,
      percentage:
        account.percentage != null ? Number(account.percentage) : null,
      isPrimary: account.isPrimary,
      settlementMethod:
        account.settlementMethod === "MANUAL" ? "MANUAL" : "ACH",
      allocationKind: account.isPrimary
        ? ("REMAINDER" as const)
        : account.percentage != null && Number(account.percentage) > 0
          ? ("PERCENTAGE" as const)
          : ("FIXED" as const),
      priority: account.sortOrder,
    })),
    postNetSplitEnabled: setup.bankingFlags.postNetSplitEnabled,
    readiness: readinessWithHours,
    td1OtherApprovedAnnual: resolvedTax.td1OtherApprovedAnnual,
    payeRefund: shared.payRules.payeRefund,
    travelLimit: shared.payRules.travelLimit,
    deductionLimit: shared.payRules,
    nisWeekMethod: shared.payRules.nisWeeks,
    nisClassBasis: shared.payRules.nisClass,
    nisEstimate: shared.payRules.nisEstimate,
    midYearPaye: shared.payRules.midYearPaye,
    bonusTax: shared.payRules.bonusTax,
    td1Claim: td1ClaimFromProfile({
      ...setup.taxProfile.td1Source,
      payeExempt: setup.profile?.exemptFromPaye ?? false,
    }),
    pensionOnlyIncome: setup.profile?.pensionOnlyIncome ?? false,
    exemptFromNis: setup.profile?.exemptFromNis ?? false,
    exemptFromHealthSurcharge:
      setup.profile?.exemptFromHealthSurcharge ?? false,
    exemptFromPaye: setup.profile?.exemptFromPaye ?? false,
    receivingNisRetirementBenefit:
      setup.profile?.receivingNisRetirementBenefit ?? false,
    nisCategoryOverride: setup.profile?.nisCategoryOverride ?? null,
    nisOverrideEffectiveFrom: setup.profile?.nisOverrideEffectiveFrom ?? null,
    nisOverrideEffectiveTo: setup.profile?.nisOverrideEffectiveTo ?? null,
    nisClasses: toNisClassInputs(nisClasses),
    classZRates: toNisClassZRateInputs(statutoryBundle.classZRates),
    nisEligibilityConfig: statutoryBundle.nisEligibility,
    payeConfig,
    healthConfig:
      healthConfig != null ? toHealthConfigInput(healthConfig) : null,
    cumulativePaye: {
      enabled: shouldUseCumulativePaye({
        taxCalculationMethod: resolvedTax.taxCalculationMethod,
        cumulativeCalculationEnabled: resolvedTax.cumulativeCalculationEnabled,
      }),
      currentEmployerTaxableYtd: currentEmployerYtdBefore.taxableEarnings,
      currentEmployerPayePaidYtd: currentEmployerYtdBefore.paye,
      currentEmployerNisPaidYtd: currentEmployerYtdBefore.nisEmployee,
      // Opening balances already cover the months before the app was used.
      monthsPaidBefore: openingYtd.taxableIncomeYtd > 0 ? null : postedEmployerYtdBefore.monthsPaid,
      priorTaxableYtd: resolvedTax.priorEmployment.taxableIncomeYtd,
      priorPayePaidYtd: resolvedTax.priorEmployment.payeDeductedYtd,
      priorNisEmployeeYtd: resolvedTax.priorEmployment.nisEmployeeYtd,
      priorOtherApprovedYtd:
        resolvedTax.priorEmployment.otherApprovedDeductionsYtd,
      monthsElapsed: monthsElapsedFromPeriodEnd(periodEnd),
      taxYear,
      employmentStartDate: setup.employee.hireDate
        ? toStatutoryAsOfDate(setup.employee.hireDate)
        : null,
      employmentEndDate: setup.employee.terminationDate
        ? toStatutoryAsOfDate(setup.employee.terminationDate)
        : null,
      previousEmploymentStatus: resolvedTax.previousEmploymentStatus,
      recognizePriorEmployment:
        resolvedTax.previousEmploymentStatus === "PREVIOUS_EMPLOYMENT" &&
        resolvedTax.priorEmployment.recordCount > 0 &&
        resolvedTax.priorEmployment.allVerified,
      personalAllowanceOverride: resolvedTax.personalAllowanceOverride,
      td1Submitted: resolvedTax.source === "tax_profile",
      birDirectionPresent: resolvedTax.birDirectionPresent,
    },
    statutoryOverrides: statutoryOverride
      ? {
          payeAmount: statutoryOverride.payeAmount,
          nisEmployeeAmount: statutoryOverride.nisEmployeeAmount,
          nisEmployerAmount: statutoryOverride.nisEmployerAmount,
          nisClassZAmount: statutoryOverride.nisClassZAmount,
          healthSurchargeAmount: statutoryOverride.healthSurchargeAmount,
          reason: statutoryOverride.reason,
        }
      : undefined,
    taxCalcNotes: [
      ...(coverage.detail ? [coverage.detail] : []),
      ...resolvedTax.calcNotes,
      ...(openingYtd.verified &&
      (openingYtd.taxableIncomeYtd > 0 || openingYtd.payeDeductedYtd > 0)
        ? [
            `Opening YTD (same employer / go-live) included in current-employer totals: taxable ${openingYtd.taxableIncomeYtd.toFixed(2)}, PAYE ${openingYtd.payeDeductedYtd.toFixed(2)}.`,
          ]
        : []),
      ...evaluatePayeExceptions({
        previousEmploymentDeclared: resolvedTax.previousEmploymentDeclared,
        priorEmploymentRecordCount: resolvedTax.priorEmployment.recordCount,
        priorEmploymentAllVerified: resolvedTax.priorEmployment.allVerified,
        cumulativeEnabled: shouldUseCumulativePaye({
          taxCalculationMethod: resolvedTax.taxCalculationMethod,
          cumulativeCalculationEnabled:
            resolvedTax.cumulativeCalculationEnabled,
        }),
      }),
    ],
  });

  const contractPeriods = buildPayslipContractPeriodBreakdowns({
    segments: coverage.segments,
    periodDays: coverage.periodDays,
    payeAmount: payslip.paye?.monthlyPaye ?? 0,
    nisEmployeeAmount: payslip.nis?.employeeMonthly ?? 0,
    nisEmployerAmount:
      payslip.nis?.category === "CLASS_Z"
        ? (payslip.nis.classZEmployerMonthly ?? 0)
        : (payslip.nis?.employerMonthly ?? 0),
    healthAmount: payslip.health?.periodAmount ?? 0,
    healthWeeklyAmount:
      payslip.health && !payslip.health.exempt
        ? payslip.health.weeklyAmount
        : undefined,
    nisBySegment:
      payslip.nisSegmentContributions?.length === coverage.segments.length
        ? payslip.nisSegmentContributions.map((row) => ({
            startDate: row.startDate,
            endDate: row.endDate,
            employeeMonthly: row.contribution.employeeMonthly,
            employerMonthly:
              row.contribution.category === "CLASS_Z"
                ? row.contribution.classZEmployerMonthly
                : row.contribution.employerMonthly,
            classCode: row.contribution.classCode,
            employeeWeekly: row.contribution.employeeWeekly,
            employerWeekly:
              row.contribution.category === "CLASS_Z"
                ? row.contribution.classZEmployerWeekly
                : row.contribution.employerWeekly,
            weeksInPeriod: row.weeksInPeriod,
          }))
        : undefined,
  });

  payslip.contractPeriods = contractPeriods;
  payslip.unpaidGapDays = coverage.unpaidGapDays;

  const periodJobTitles = [
    ...new Set(contractPeriods.map((period) => period.jobTitle.trim()).filter(Boolean)),
  ];

  return {
    payslip,
    meta: {
      organizationName:
        options?.organizationName?.trim() ||
        organization?.legalName?.trim() ||
        organization?.name?.trim() ||
        "Organization",
      legalName: organization?.legalName ?? null,
      shortName: organization?.shortName ?? null,
      organizationCode: organization?.code ?? null,
      payPeriodStart: periodStart.toISOString().slice(0, 10),
      payPeriodEnd: periodEnd.toISOString().slice(0, 10),
      jobTitle:
        periodJobTitles.length > 1
          ? periodJobTitles.join(" · ")
          : periodJobTitles[0] ?? setup.employee.jobTitle,
      departmentName: setup.employee.departmentName,
      watermarkSrc,
      logoSrc,
      showAnnualTd1Deductions,
      lineDetails,
      showSoftwareAttribution,
      printFormat,
    },
    statutory: {
      ...toPayslipStatutorySnapshot(statutoryBundle),
      td1: payslip.paye?.td1
        ? {
            incomeYear: taxYear,
            taxMode: payslip.paye.td1.mode,
            td1Status: payslip.paye.td1.status,
            personalAllowance: payslip.paye.td1.personalAllowance,
            annualAllowableNis: payslip.paye.td1.allowableNis,
            otherEligibleDeductions: payslip.paye.td1.otherEligibleDeductions,
            totalAnnualTd1Applied: payslip.paye.td1.annualDeductionsApplied,
            taxCredits: payslip.paye.td1.taxCreditsApplied,
            taxableEarnings: payslip.paye.annualTaxableIncome,
            chargeableIncome: payslip.paye.chargeableIncome,
            payeDeducted: payslip.paye.monthlyPaye,
            methodology: payslip.paye.td1.methodology,
            disclosure: payslip.paye.td1.disclosure,
          }
        : null,
      priorEmployment:
        resolvedTax.priorEmployment.recordCount > 0
          ? {
              taxableIncomeYtd: resolvedTax.priorEmployment.taxableIncomeYtd,
              payeDeductedYtd: resolvedTax.priorEmployment.payeDeductedYtd,
              recordCount: resolvedTax.priorEmployment.recordCount,
              allVerified: resolvedTax.priorEmployment.allVerified,
            }
          : null,
    },
  };
}
