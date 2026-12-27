/**
 * Assembles a single-period payslip preview from contract earnings,
 * statutory configs, and bank split rules (client-safe).
 *
 * Period = one calendar month. Contract base salary is treated as monthly;
 * allowances are normalised to monthly equivalents. Without an allowance
 * treatment, taxable pay is base salary plus any line with isTaxable, and
 * that same figure is used for PAYE, NIS and Health. A treatment splits
 * those three bases.
 */

import { handSetPayeWarning } from "@/src/modules/payroll/lib/hand-set-paye";
import {
  deductionCode,
  earningCode,
  type DeductionCode,
  type EarningCode,
  type PayLineCode,
} from "@/src/modules/payroll/lib/pay-line-codes";
import {
  classifyAllowancePeriod,
  type AllowancePeriodInput,
} from "@/src/modules/payroll/lib/allowance-classification";
import type { Td4EarningField } from "@/src/modules/payroll/lib/td4-mapping";
import type { HealthSurchargeResult } from "@/src/modules/payroll/lib/health-surcharge";
import {
  computeHealthSurcharge,
  type HealthSurchargeConfigInput,
} from "@/src/modules/payroll/lib/health-surcharge";
import {
  countWeeksCoveredByRanges,
  type ContributionWeekMethod,
  countMondaysInRange,
  projectEmployeeNisAnnual,
} from "@/src/modules/payroll/lib/contribution-weeks";
import {
  limitsFromPayeConfig,
  resolveAnnualTd1,
  TD1_TAX_EXEMPT_LINE,
  type Td1ClaimInput,
  type Td1Resolution,
} from "@/src/modules/payroll/lib/td1-resolution";
import type { NisContributionResult } from "@/src/modules/payroll/lib/nis-contribution";
import {
  computeEmployeeNisStatutory,
  nisClassEarnings,
  type NisClassBasis,
  type NisEarningsClassInput,
} from "@/src/modules/payroll/lib/nis-contribution";
import {
  computeNisByCoverageSegments,
  type NisCoverageSegmentResult,
} from "@/src/modules/payroll/lib/nis-coverage-segments";
import type { NisClassZRateInput } from "@/src/modules/payroll/lib/nis-class-z";
import type {
  NisContributionCategory,
  NisEligibilityConfigInput,
} from "@/src/modules/payroll/lib/nis-eligibility";
import type { PayeContributionResult } from "@/src/modules/payroll/lib/paye-contribution";
import { addBonusTax, yearPayWithoutBonus } from "@/src/modules/payroll/lib/one-off-pay-tax";
import { payeRefundThisPeriod } from "@/src/modules/payroll/lib/paye-refund";
import type { LeavePayoutMark } from "@/src/modules/payroll/lib/leave-payout";
import {
  LIMITED_DEDUCTION_CODES,
  deductionRoom,
  takeWithinRoom,
  type DeductionLimitRule,
} from "@/src/modules/payroll/lib/deduction-limit";
import type { BonusTaxMethod, PayeRefundMethod } from "@/src/modules/payroll/lib/pay-rules";
import {
  computePayeContribution,
  type PayeTaxConfigInput,
} from "@/src/modules/payroll/lib/paye-contribution";
import type { PayslipContractPeriodBreakdown } from "@/src/modules/payroll/lib/payslip-contract-periods";
import { APP_TIME_ZONE } from "@/src/lib/today";

export type { PayslipContractPeriodBreakdown };
export type { NisCoverageSegmentResult };
import { computeCumulativePayeContribution } from "@/src/modules/payroll/lib/cumulative-paye";
import {
  computeTaxYearPeriodPaye,
  shouldUseTaxYearPeriodPaye,
  type PreviousEmploymentStatusCode,
} from "@/src/modules/payroll/lib/tax-year-period-paye";
import {
  bankFixedAmountTotal,
  type PayrollReadinessResult,
} from "@/src/modules/payroll/lib/payroll-readiness";
import { formatDisplayDate } from "@/src/lib/format";
import { resolveNisEligibility } from "@/src/modules/payroll/lib/nis-eligibility";
import type { PayslipLineDetailVisibility } from "@/src/modules/payroll/lib/payslip-appearance";
import { applyPostNetBankAllocations } from "@/src/modules/payroll/lib/post-net-bank-allocations";
import {
  addCents,
  fromCents,
  roundToCents,
  subCents,
  sumMoney,
  toCents,
} from "@/src/modules/payroll/lib/money";
import type { SickPayDay } from "@/src/modules/payroll/lib/extended-sick-pay";

export type LeaveCutMark = { leaveRequestId?: string; countsForGratuity?: boolean };

export type PayslipLineItem = {
  label: string;
  amount: number;
  /**
   * Pay engine: what the line is (pay-line-codes.ts). Lines in payslips
   * saved before v0.131.0 have none; read them with earningCode /
   * deductionCode, which fall back to the label.
   */
  code?: PayLineCode;
  /** Optional detail shown under the label (e.g. class code, weekly rate). */
  detail?: string;
  /**
   * PAYE-only secondary line stored with the calculation. Omitted when the
   * snapshot has no TD1 fact. Display only — not a deduction.
   */
  disclosure?: string;
  /** Approved exempt portion of this line. Used for the TD4 travel dispensation when the line is travel. */
  approvedExempt?: number;
  td4Category?: Td4EarningField;
  /** Unused leave paid out: posting takes these days off the leave balance. */
  leavePayout?: LeavePayoutMark;
  /** Back pay taxed when paid: the decision this line settles (marked paid when posted). */
  backPay?: { decisionId: string };
  /** NIS benefit taken off: the record it settles (marked taken when posted). */
  nisBenefit?: { offsetId: string };
  /** Leave not paid in full: which leave (when it is made up to full pay), and whether gratuity still counts it in full. */
  leaveCut?: LeaveCutMark;
};

/** Label hints for earning lines promoted into the identity meta rows. */
const PAYSLIP_META_SALARY_HINTS = ["base salary", "salary"] as const;
const PAYSLIP_META_TRAVEL_HINTS = ["travel"] as const;
const PAYSLIP_META_PHONE_HINTS = ["phone", "telephone"] as const;

function labelMatchesHints(
  label: string,
  hints: readonly string[],
): boolean {
  const normalized = label.toLowerCase();
  return hints.some((hint) => normalized.includes(hint));
}

/** Salary / travelling / phone lines shown in meta — not again above Gross. */
export function isPayslipMetaAllowanceLine(line: PayslipLineItem): boolean {
  return (
    labelMatchesHints(line.label, PAYSLIP_META_SALARY_HINTS) ||
    labelMatchesHints(line.label, PAYSLIP_META_TRAVEL_HINTS) ||
    labelMatchesHints(line.label, PAYSLIP_META_PHONE_HINTS)
  );
}

export function findPayslipMetaAllowanceAmount(
  earnings: PayslipLineItem[],
  kind: "salary" | "travel" | "phone",
): number | undefined {
  const hints =
    kind === "salary"
      ? PAYSLIP_META_SALARY_HINTS
      : kind === "travel"
        ? PAYSLIP_META_TRAVEL_HINTS
        : PAYSLIP_META_PHONE_HINTS;
  const matches = earnings.filter((line) =>
    labelMatchesHints(line.label, hints),
  );
  if (matches.length === 0) {
    return undefined;
  }
  // Multiple base-salary lines (split contract month) — sum for the header total.
  return matches.reduce((sum, line) => sum + line.amount, 0);
}

/** When a month has several salary lines, keep them visible in the earnings table. */
export function isPayslipEarningsTableLine(
  line: PayslipLineItem,
  earnings: PayslipLineItem[],
): boolean {
  const salaryLineCount = earnings.filter((entry) =>
    labelMatchesHints(entry.label, PAYSLIP_META_SALARY_HINTS),
  ).length;
  if (
    salaryLineCount > 1 &&
    labelMatchesHints(line.label, PAYSLIP_META_SALARY_HINTS)
  ) {
    return true;
  }
  return !isPayslipMetaAllowanceLine(line);
}

export type PayslipBankLine = {
  bankName: string;
  /**
   * Plaintext account number — must not be persisted on snapshots or audits.
   * Prefer accountNumberMasked; payment flows enrich from encrypted storage.
   */
  accountNumber?: string;
  accountNumberMasked: string;
  amount: number;
  kind: "FIXED" | "PERCENTAGE" | "REMAINDER";
  /** SAVINGS | CHEQUING when known — used by disbursement export fallback. */
  accountType?: string | null;
  /** MANUAL destinations are paid outside ACH. */
  settlementMethod?: "ACH" | "MANUAL" | null;
};

export type PayslipEarningInput = {
  label: string;
  /** Amount at the stated source frequency. */
  amount: number;
  frequency: string;
  isTaxable: boolean;
  source: "CONTRACT_SALARY" | "CONTRACT_ALLOWANCE" | "VARIABLE_EARNING";
  /** What the line is; defaults from `source` (salary, allowance, other). */
  code?: EarningCode;
  detail?: string;
  /**
   * When set, PAYE, NIS and Health use this treatment instead of `isTaxable`.
   * `amount` on the treatment is ignored; the period amount is used.
   */
  treatment?: Omit<AllowancePeriodInput, "amount">;
  /** Unused leave paid out at contract end. */
  leavePayout?: LeavePayoutMark;
  /** Back pay taxed when paid: the decision this line settles (marked paid when posted). */
  backPay?: { decisionId: string };
  /** NIS benefit taken off: the record it settles (marked taken when posted). */
  nisBenefit?: { offsetId: string };
  /** Leave not paid in full: which leave (when it is made up to full pay), and whether gratuity still counts it in full. */
  leaveCut?: LeaveCutMark;
};

export type PayslipDeductionInput = {
  label: string;
  amount: number;
  /** What the line is; worked out from the label when absent. */
  code?: DeductionCode;
  isTaxable?: boolean;
  detail?: string;
  /** The recurring item (loan, savings) behind the line, for its balance. */
  recurringItemId?: string;
  /** NIS benefit taken off after tax: the record it settles. */
  nisBenefit?: { offsetId: string };
  /** Leave not paid in full: which leave (when it is made up to full pay), and whether gratuity still counts it in full. */
  leaveCut?: LeaveCutMark;
};

export type PayslipBankAccountInput = {
  bankName: string;
  accountNumber: string;
  amount: number | null;
  isPrimary: boolean;
  /** SAVINGS | CHEQUING — carried into bankDistribution when present. */
  accountType?: string | null;
  /** Used when postNetSplitEnabled — percentage of full take-home (0–100). */
  percentage?: number | null;
  /** Used when postNetSplitEnabled. */
  allocationKind?: "FIXED" | "PERCENTAGE" | "REMAINDER";
  priority?: number;
  /** MANUAL = paid outside ACH; shown as a clear deduction line. */
  settlementMethod?: "ACH" | "MANUAL" | null;
};

export type AssemblePayslipPreviewInput = {
  /** Extended sick days this payslip holds back or settles (carried into the result). */
  sickPay?: SickPayDay[];
  employee: {
    id: string;
    employeeNumber: string;
    displayName: string;
    dateOfBirth?: string | null;
    nisNumber?: string | null;
    birNumber?: string | null;
  };
  currency: string;
  payFrequency: string;
  paymentMethod: "BANK_TRANSFER" | "CHEQUE" | "CASH";
  /** Period reference date (defaults to today). Used for period label + Health age. */
  asOf?: Date;
  periodStart?: Date;
  periodEnd?: Date;
  /**
   * Contract pay segments for the period. When provided, NIS and Health weeks
   * count only Mondays covered by at least one segment (weeks worked). Health
   * still uses the standard weekly rate. When omitted, both count every Monday
   * in the period.
   */
  contributionCoverageRanges?: Array<{ startDate: string; endDate: string }>;
  /**
   * When provided, NIS class is resolved per segment from that segment’s
   * taxable earnings × Mondays covered by the segment (then summed).
   * Non-contract taxable (variables) is weight-allocated across segments.
   */
  nisCoverageSegments?: Array<{
    startDate: string;
    endDate: string;
    taxableEarnings: number;
  }>;
  earnings: PayslipEarningInput[];
  deductions?: PayslipDeductionInput[];
  bankAccounts: PayslipBankAccountInput[];
  /**
   * When true, FIXED then PERCENTAGE then REMAINDER split full take-home;
   * fixed amounts are NOT payslip deductions. Default false (Phase 1 math).
   */
  postNetSplitEnabled?: boolean;
  readiness: PayrollReadinessResult;
  td1OtherApprovedAnnual?: number;
  /** Pay rules: refund PAYE taken too much this year in payroll. */
  payeRefund?: PayeRefundMethod;
  /** Pay rules: tax-free limit a month for a travelling dispensation. */
  travelLimit?: number;
  /** Pay rules: limit on loans and other deductions. */
  deductionLimit?: DeductionLimitRule;
  /** Pay rules: which weeks count for NIS and Health Surcharge (Mondays when absent). */
  nisWeekMethod?: ContributionWeekMethod;
  /** Pay rules: what pay picks the NIS class (the period's when absent). */
  nisClassBasis?: NisClassBasis;
  /** Pay rules: NIS counted for the PAYE estimate before any is paid (weekly × 52 when absent). */
  nisEstimate?: "WEEKLY_52" | "WEEKS_EMPLOYED";
  /** Pay rules: PAYE for a mid-year hire (counts only the months employed when absent). */
  midYearPaye?: "EMPLOYED_MONTHS" | "FULL_YEAR";
  /** Pay rules: PAYE on a Bonus line (taxed like the month's other pay when absent). */
  bonusTax?: BonusTaxMethod;
  /**
   * Employee TD1 for this income year. When omitted, PAYE keeps the legacy
   * allowance path and the payslip does not invent a TD1 line.
   */
  td1Claim?: Td1ClaimInput;
  pensionOnlyIncome?: boolean;
  exemptFromNis?: boolean;
  exemptFromHealthSurcharge?: boolean;
  exemptFromPaye?: boolean;
  receivingNisRetirementBenefit?: boolean;
  nisCategoryOverride?: NisContributionCategory | null;
  nisOverrideEffectiveFrom?: string | null;
  nisOverrideEffectiveTo?: string | null;
  nisClasses: NisEarningsClassInput[];
  classZRates?: NisClassZRateInput[];
  nisEligibilityConfig?: NisEligibilityConfigInput;
  payeConfig: PayeTaxConfigInput | null;
  healthConfig: HealthSurchargeConfigInput | null;
  /** Phase 4–5 / tax-year projection: cumulative or hire-aware PAYE. */
  cumulativePaye?: {
    enabled: boolean;
    currentEmployerTaxableYtd: number;
    currentEmployerPayePaidYtd: number;
    currentEmployerNisPaidYtd: number;
    /** Earlier months this year with a full payslip here; null when opening balances cover them. */
    monthsPaidBefore?: number | null;
    priorTaxableYtd: number;
    priorPayePaidYtd: number;
    priorNisEmployeeYtd: number;
    priorOtherApprovedYtd: number;
    /** @deprecated Prefer tax-year projection; kept for legacy cumulative. */
    monthsElapsed: number;
    taxYear?: number;
    employmentStartDate?: Date | string | null;
    employmentEndDate?: Date | string | null;
    previousEmploymentStatus?: PreviousEmploymentStatusCode | null;
    recognizePriorEmployment?: boolean;
    personalAllowanceOverride?: number | null;
    td1Submitted?: boolean;
    birDirectionPresent?: boolean;
  };
  /** Phase 6: treat non-taxable earnings explicitly (default uses isTaxable). */
  taxTreatmentNotes?: string[];
  /** Phase 7: absolute period overrides after computed statutory. */
  statutoryOverrides?: {
    payeAmount?: number | null;
    nisEmployeeAmount?: number | null;
    nisEmployerAmount?: number | null;
    nisClassZAmount?: number | null;
    healthSurchargeAmount?: number | null;
    reason?: string | null;
  };
  /** Extra calc notes from tax profile / prior employment resolve. */
  taxCalcNotes?: string[];
};

export type PayslipPreview = {
  employee: {
    id: string;
    employeeNumber: string;
    displayName: string;
    nisNumber: string | null;
    birNumber: string | null;
  };
  period: {
    label: string;
    asOf: string;
    payFrequency: string;
    paymentMethod: string;
  };
  currency: string;
  earnings: PayslipLineItem[];
  baseSalary: number;
  allowancesTotal: number;
  grossPay: number;
  /** PAYE taxable emoluments for the period. Not the NIS or Health base. */
  monthlyTaxableEarnings: number;
  /** NIS assessable cash. Equals monthlyTaxableEarnings when no treatment is set. */
  monthlyNisAssessableEarnings?: number;
  /** Approved non-taxable cash still included in gross pay. */
  monthlyNonTaxableEarnings?: number;
  /** Expense reimbursements, excluded from gross employment cash. */
  monthlyReimbursements?: number;
  deductions: PayslipLineItem[];
  totalDeductions: number;
  netPay: number;
  /**
   * When Pay rules limit deductions: what each recurring item actually took
   * this period (0 when not taken), so posting lowers its balance by that.
   */
  recurringTaken?: Record<string, number>;
  employerContributions: PayslipLineItem[];
  bankDistribution: PayslipBankLine[] | null;
  nis: NisContributionResult | null;
  /**
   * Per-segment NIS when `nisCoverageSegments` drove the calculation.
   * Used to stamp real EE/ER amounts onto contract period cards / NIS sheet.
   */
  nisSegmentContributions?: NisCoverageSegmentResult[];
  paye: PayeContributionResult | null;
  health: HealthSurchargeResult | null;
  readiness: PayrollReadinessResult;
  warnings: string[];
  notes: string[];
  /**
   * When a month spans multiple contracts (or a break), each paid segment is
   * listed here with salary and statutory amounts (NIS per segment; PAYE/Health
   * allocated by taxable weight).
   */
  contractPeriods?: PayslipContractPeriodBreakdown[];
  /** Calendar days in the pay period with no contract coverage (unpaid). */
  unpaidGapDays?: number;
  /** Extended sick days this payslip holds back or settles; recorded when a regular run posts. */
  sickPay?: SickPayDay[];
};

const PAYSLIP_PERIOD_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Caveats that apply only to live / draft previews — never show on posted slips. */
export const PAYSLIP_PREVIEW_CAVEAT_NOTES = [
  "Preview only — not a posted pay run.",
  "Non-taxable allowances remain in gross pay. PAYE, NIS and Health each follow the allowance treatment; a PAYE exemption does not by itself remove NIS or Health.",
  "Base salary and recurring allowances are pro-rated by calendar days worked when hire, termination, or contract dates fall inside the period.",
  "Health Surcharge uses contribution weeks (Mondays) in the pay period, not a 52/12 monthly average.",
] as const;

const PREVIEW_CAVEAT_NOTE_SET = new Set<string>(PAYSLIP_PREVIEW_CAVEAT_NOTES);

/**
 * Notes shown under the payslip footer. Posted slips drop preview caveats
 * (snapshots may still contain them from when the run was drafted).
 */
export function notesForPayslipDisplay(
  notes: string[],
  isOfficial: boolean,
): string[] {
  if (!isOfficial) {
    return notes;
  }

  return notes.filter((note) => !PREVIEW_CAVEAT_NOTE_SET.has(note));
}

/**
 * Line `detail` text safe to show on employee-facing payslips.
 * Hides override reasons and internal PAYE estimate audit strings.
 */
export function payslipLineDetailForDisplay(
  detail: string | undefined | null,
): string | null {
  if (detail == null) {
    return null;
  }
  const trimmed = detail.trim();
  if (!trimmed) {
    return null;
  }
  if (/^override\b/i.test(trimmed)) {
    return null;
  }
  if (/paye amount overridden/i.test(trimmed)) {
    return null;
  }
  if (/tax-year paye\b/i.test(trimmed)) {
    return null;
  }
  if (/tax-year estimate\b/i.test(trimmed)) {
    return null;
  }
  if (/^annual tax\b/i.test(trimmed)) {
    return null;
  }
  if (/employment start used for estimate/i.test(trimmed)) {
    return null;
  }
  if (/prior-employer ytd\b/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function isPayslipPayeLabel(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return normalized === "paye" || normalized === "paye (income tax)";
}

/**
 * Secondary line under a payslip row. PAYE shows only a TD1 disclosure that
 * was already stored. The org toggle hides that text without changing PAYE.
 * Historical slips with no disclosure omit the line.
 */
/** Small print on a minus PAYE line (Pay rules: refund in payroll). */
export const PAYE_REFUND_LINE_TEXT = "Refund of PAYE taken too much this year";

export function payslipLineSecondaryForDisplay(
  line: PayslipLineItem,
  options?: { showAnnualTd1?: boolean },
): string | null {
  if (isPayslipPayeLabel(line.label)) {
    const disclosure = options?.showAnnualTd1 === false ? "" : (line.disclosure?.trim() ?? "");
    if (line.amount < 0) {
      return [PAYE_REFUND_LINE_TEXT, disclosure].filter(Boolean).join(" · ");
    }
    return disclosure ? disclosure : null;
  }
  return payslipLineDetailForDisplay(line.detail);
}

/** Convert an allowance/salary amount at its source frequency to a monthly period amount. */
export function toMonthlyPeriodAmount(
  amount: number,
  frequency: string,
): number {
  if (!Number.isFinite(amount)) {
    return 0;
  }

  switch (frequency.toUpperCase().replaceAll(" ", "_")) {
    case "WEEKLY":
      return roundToCents((amount * 52) / 12);
    case "BIWEEKLY":
      return roundToCents((amount * 26) / 12);
    case "FORTNIGHTLY":
      return roundToCents((amount * 26) / 12);
    case "SEMI_MONTHLY":
      return roundToCents(amount * 2);
    case "ANNUAL":
      return roundToCents(amount / 12);
    case "ONE_TIME":
      return 0;
    case "MONTHLY":
    case "PER_PAY_PERIOD":
    default:
      return roundToCents(amount);
  }
}

export function maskAccountNumber(accountNumber: string): string {
  const trimmed = accountNumber.trim();
  if (!trimmed || trimmed.toUpperCase() === "MANUAL") {
    return "";
  }
  if (trimmed.length <= 4) {
    return trimmed;
  }
  return `••••${trimmed.slice(-4)}`;
}

/** Payslip deduction label for a fixed/percentage payment allocation. */
export function paymentAllocationDeductionLabel(input: {
  bankName: string;
  settlementMethod?: "ACH" | "MANUAL" | null;
}): string {
  const name = input.bankName.trim() || "Payment destination";
  if (input.settlementMethod === "MANUAL") {
    return `Manual payment — ${name}`;
  }
  return `Bank transfer — ${name}`;
}

export function paymentAllocationDeductionDetail(input: {
  accountNumber: string;
  settlementMethod?: "ACH" | "MANUAL" | null;
}): string | undefined {
  if (input.settlementMethod === "MANUAL") {
    return "Paid outside ACH";
  }
  const masked = maskAccountNumber(input.accountNumber);
  return masked || undefined;
}

/** Fixed/manual payment allocation lines shown in the deductions section. */
export function isPaymentAllocationDeduction(line: PayslipLineItem): boolean {
  return (
    line.label.startsWith("Bank transfer —") ||
    line.label.startsWith("Manual payment —")
  );
}

const MANUAL_PAYMENT_LABEL_PREFIX = "Manual payment —";

/**
 * Payslip display label for a deduction line.
 * Manual (outside-ACH) allocations and bank transfers show just the payee
 * or bank name. Stored labels keep their prefixes so exports still match.
 */
export function payslipDeductionLabelForDisplay(label: string): string {
  if (label.startsWith(MANUAL_PAYMENT_LABEL_PREFIX)) {
    return label.slice(MANUAL_PAYMENT_LABEL_PREFIX.length).trim() || label;
  }
  const bank = label.match(/^Bank transfer\s+[—–-]\s+(.+)$/i);
  const bankName = bank?.[1]?.trim();
  return bankName || label;
}

const BASE_PAY_EARNING_LABEL =
  /^(?:base salary|basic salary|basic pay|base pay|salary)(?:\s*[—–-]\s*.*)?$/i;

/**
 * Earnings-summary label. Display only; stored snapshot labels stay as saved.
 * Base or basic pay renders as "Base salary", including a dangling dash or a
 * job-title suffix after one ("Base salary —", "Salary —", "Base salary — Manager").
 * Other lines keep their names. A dash with nothing after it is removed
 * ("Travelling —" → "Travelling"). A real suffix on those lines stays.
 */
export function payslipEarningLabelForDisplay(label: string): string {
  const trimmed = label.trim().replace(/\s+/g, " ");
  if (BASE_PAY_EARNING_LABEL.test(trimmed)) {
    return "Base salary";
  }
  const withoutDangling = trimmed.replace(/(?:\s*[—–-]\s*)+$/u, "").trim();
  return withoutDangling || trimmed;
}

/** Registered name shown for Tobago Urban & Rural Housing Corporation (TURHC). */
export const TURHC_REGISTERED_NAME =
  "Tobago Urban & Rural Housing Corporation Limited";

function isTurhcOrganizationHint(value: string | null | undefined): boolean {
  const normalized = value?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
  if (!normalized) {
    return false;
  }
  if (normalized === "turhc") {
    return true;
  }
  return (
    normalized.includes("tobago urban") &&
    normalized.includes("rural housing")
  );
}

/**
 * Header employer name. Uses the organisation legal name when it is already
 * the TURHC registered name; otherwise shows that registered name for TURHC.
 * Other organisations keep the name already on the slip.
 */
export function payslipEmployerNameForDisplay(input: {
  organizationName: string;
  legalName?: string | null;
  shortName?: string | null;
  organizationCode?: string | null;
}): string {
  const legal = input.legalName?.trim() ?? "";
  if (legal === TURHC_REGISTERED_NAME) {
    return legal;
  }
  const turhc = [
    input.organizationName,
    input.shortName,
    input.organizationCode,
    legal,
  ].some((value) => isTurhcOrganizationHint(value));
  if (turhc) {
    return TURHC_REGISTERED_NAME;
  }
  return input.organizationName.trim() || legal || "Organization";
}

/** Employee statutory lines. Matched on the stored label, before display rename. */
export function isPayslipStatutoryDeductionLabel(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  return (
    normalized === "nis (employee)" ||
    normalized === "paye" ||
    normalized === "paye (income tax)" ||
    normalized === "health surcharge"
  );
}

/** Which appearance switch covers a deduction. Matched on the stored label. */
function payslipLineDetailKey(
  label: string,
): keyof PayslipLineDetailVisibility | null {
  const normalized = label.trim().toLowerCase();
  if (isPayslipPayeLabel(label)) {
    // PAYE has its own annual TD1 switch.
    return null;
  }
  if (normalized === "nis (employee)") {
    return "nis";
  }
  if (normalized === "health surcharge") {
    return "healthSurcharge";
  }
  if (/^manual payment\s+[—–-]/.test(normalized)) {
    return "outsideAch";
  }
  if (/^bank transfer\s+[—–-]/.test(normalized)) {
    return "bankTransferAccount";
  }
  return "otherDeductions";
}

/**
 * Drops the small print the organisation switched off. Takes stored lines,
 * before display rename. Labels, amounts, and order are unchanged.
 */
export function hidePayslipLineDetails(
  lines: PayslipLineItem[],
  visibility: PayslipLineDetailVisibility | undefined,
): PayslipLineItem[] {
  if (!visibility) {
    return lines;
  }
  return lines.map((line) => {
    const key = payslipLineDetailKey(line.label);
    return key && !visibility[key] ? { ...line, detail: undefined } : line;
  });
}

export type PayslipDeductionDisplayGroups = {
  statutory: PayslipLineItem[];
  voluntary: PayslipLineItem[];
};

/**
 * Deductions for the payslip document.
 * Non-primary bank transfers stay in the voluntary group (name only; the
 * stored account mask stays in `detail`). The primary remainder is not a
 * deduction line and is not added here. Labels are display names; stored
 * snapshot labels are unchanged.
 */
export function payslipDeductionsForDisplay(
  lines: PayslipLineItem[],
): PayslipDeductionDisplayGroups {
  const statutory: PayslipLineItem[] = [];
  const voluntary: PayslipLineItem[] = [];
  for (const line of lines) {
    const display = {
      ...line,
      label: payslipDeductionLabelForDisplay(line.label),
    };
    if (isPayslipStatutoryDeductionLabel(line.label)) {
      statutory.push(display);
    } else {
      voluntary.push(display);
    }
  }
  return { statutory, voluntary };
}

/**
 * Sum of the lines shown under deductions, including non-primary bank
 * transfers and other voluntary amounts. The primary remainder is absent
 * from `lines`, so it is not included.
 */
export function payslipDisplayedDeductionTotal(lines: PayslipLineItem[]): number {
  const { statutory, voluntary } = payslipDeductionsForDisplay(lines);
  return sumMoney(
    ...statutory.map((line) => line.amount),
    ...voluntary.map((line) => line.amount),
  );
}

/**
 * Net shown on the document: gross minus every stored employee deduction,
 * including non-primary bank transfers. That is the stored net, which is
 * what was paid to the primary bank.
 */
export function payslipDisplayedNetPay(input: {
  grossPay: number;
  deductions: PayslipLineItem[];
}): number {
  return fromCents(
    subCents(
      toCents(input.grossPay),
      toCents(payslipDisplayedDeductionTotal(input.deductions)),
    ),
  );
}

export type PayslipNetPayBank = {
  bankName: string;
  accountNumberMasked: string | null;
};

/**
 * Primary bank that receives the stored net (remainder). Not a deduction.
 * Cheque, cash, and a zero remainder stay unlabeled.
 */
export function payslipNetPayBank(
  lines: PayslipBankLine[] | null | undefined,
): PayslipNetPayBank | null {
  const remainder = (lines ?? []).find(
    (line) => line.kind === "REMAINDER" && line.amount > 0,
  );
  const bankName = remainder?.bankName.trim();
  if (!bankName) {
    return null;
  }
  const masked = remainder?.accountNumberMasked.trim() ?? "";
  return {
    bankName,
    accountNumberMasked: masked || null,
  };
}

/**
 * "Account ending 0331" from a stored mask. Returns null when the mask has
 * no four-digit ending — the caller must not invent an account.
 */
export function payslipAccountEndingLabel(
  masked: string | null | undefined,
): string | null {
  const value = masked?.trim() ?? "";
  if (!value) {
    return null;
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) {
    return null;
  }
  return `Account ending ${digits.slice(-4)}`;
}

/**
 * Net-pay destination only: four dots and the last four stored digits
 * (`....9431`). No words, and no bullet characters from the stored mask.
 */
export function payslipRemainderAccountMask(
  masked: string | null | undefined,
): string | null {
  const digits = (masked?.trim() ?? "").replace(/\D/g, "");
  if (digits.length < 4) {
    return null;
  }
  return `....${digits.slice(-4)}`;
}

/** Pay frequency for the header, once: "Monthly". */
export function payslipFrequencyLabel(
  value: string | null | undefined,
): string {
  const normalized = value?.trim().toLowerCase().replaceAll("_", " ") ?? "";
  if (!normalized) {
    return "";
  }
  return normalized.replace(/\b\w/g, (character) => character.toUpperCase());
}

const PAYSLIP_HEADER_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function payslipHeaderDateParts(
  value: string | null | undefined,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value?.trim() ?? "");
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return { year, month, day };
}

/** Compact header date, e.g. `01 Dec 2026`. Null when the value is absent. */
export function formatPayslipHeaderDate(
  value: string | null | undefined,
): string | null {
  const parts = payslipHeaderDateParts(value);
  if (!parts) {
    return null;
  }
  const day = String(parts.day).padStart(2, "0");
  return `${day} ${PAYSLIP_HEADER_MONTHS[parts.month - 1]} ${parts.year}`;
}

function payslipHeaderIso(
  value: string | null | undefined,
): string | null {
  const parts = payslipHeaderDateParts(value);
  if (!parts) {
    return null;
  }
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

/**
 * Pay period for the header: the days actually paid, on one line.
 * Calendar bounds come from the payroll period, or from the month of a
 * monthly slip when those bounds are absent. A hire or contract start that
 * falls inside the period moves the first day forward. The last day stays
 * the period end. Someone paid for the whole month still sees the 1st.
 */
export function payslipPayPeriodLabel(input: {
  periodStart?: string | null;
  periodEnd?: string | null;
  asOf?: string | null;
  payFrequency?: string | null;
  /** Hire dates and contract starts. Only a date inside the period is used. */
  coverageStarts?: Array<string | null | undefined> | null;
}): string | null {
  let startIso = payslipHeaderIso(input.periodStart);
  let endIso = payslipHeaderIso(input.periodEnd);

  if (!startIso || !endIso) {
    const frequency = input.payFrequency?.trim().toLowerCase() ?? "";
    if (frequency !== "monthly") {
      return null;
    }
    const asOf = payslipHeaderDateParts(input.asOf);
    if (!asOf) {
      return null;
    }
    const lastDay = new Date(Date.UTC(asOf.year, asOf.month, 0)).getUTCDate();
    startIso = `${asOf.year}-${String(asOf.month).padStart(2, "0")}-01`;
    endIso = `${asOf.year}-${String(asOf.month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  }

  let paidStartIso = startIso;
  for (const candidate of input.coverageStarts ?? []) {
    const iso = payslipHeaderIso(candidate);
    if (!iso || iso <= startIso || iso > endIso) {
      continue;
    }
    if (paidStartIso === startIso || iso < paidStartIso) {
      paidStartIso = iso;
    }
  }

  const start = formatPayslipHeaderDate(paidStartIso);
  const end = formatPayslipHeaderDate(endIso);
  if (!start || !end) {
    return null;
  }
  return `${start} – ${end}`;
}

/**
 * Paid-days range for the employee block. Same dates as
 * {@link payslipPayPeriodLabel}, with the start year omitted when both
 * days fall in the same year: `07 Dec – 31 Dec 2026`.
 */
export function payslipPaidDaysLabel(
  input: Parameters<typeof payslipPayPeriodLabel>[0],
): string | null {
  const full = payslipPayPeriodLabel(input);
  if (!full) {
    return null;
  }
  const match =
    /^(\d{2} [A-Z][a-z]{2}) (\d{4}) – (\d{2} [A-Z][a-z]{2}) (\d{4})$/.exec(
      full,
    );
  if (!match || match[2] !== match[4]) {
    return full;
  }
  return `${match[1]} – ${match[3]} ${match[4]}`;
}

function snapshotRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function snapshotText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed || null;
}

/**
 * Payslip number already stored on the snapshot. Does not invent one.
 */
export function payslipReferenceFromSnapshot(snapshot: unknown): string | null {
  const root = snapshotRecord(snapshot);
  if (!root) {
    return null;
  }
  const meta = snapshotRecord(root.meta);
  const payslip = snapshotRecord(root.payslip);
  const candidates = [
    meta?.payslipNumber,
    meta?.payslipReference,
    payslip?.payslipNumber,
    payslip?.referenceNumber,
    root.payslipNumber,
    root.referenceNumber,
  ];
  for (const candidate of candidates) {
    const text = snapshotText(candidate);
    if (text) {
      return text;
    }
  }
  return null;
}

function getTrinidadMonthParts(referenceDate: Date): {
  year: number;
  month: number;
} {
  const parts = new Intl.DateTimeFormat("en-TT", {
    month: "2-digit",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  }).formatToParts(referenceDate);

  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);

  return { year, month };
}

export function getPreviousPayslipPeriod(referenceDate = new Date()): string {
  let { year, month } = getTrinidadMonthParts(referenceDate);

  month -= 1;

  if (month === 0) {
    month = 12;
    year -= 1;
  }

  return `${year}-${String(month).padStart(2, "0")}`;
}

export function getCurrentPayslipPeriod(referenceDate = new Date()): string {
  const { year, month } = getTrinidadMonthParts(referenceDate);
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Default live-preview period: previous month, unless that month ends before
 * contract/hire coverage begins — then use the current month so joiners are
 * not shown a $0 slip against an active contract.
 */
export function resolveDefaultLivePayslipPeriod(input?: {
  referenceDate?: Date;
  coverageStartDate?: string | Date | null;
}): string {
  const referenceDate = input?.referenceDate ?? new Date();
  const previous = getPreviousPayslipPeriod(referenceDate);
  const current = getCurrentPayslipPeriod(referenceDate);
  const coverageStart = input?.coverageStartDate;

  if (!coverageStart) {
    return previous;
  }

  const coverageIso =
    typeof coverageStart === "string"
      ? coverageStart.slice(0, 10)
      : coverageStart.toISOString().slice(0, 10);
  const previousEnd = payslipPeriodToAsOfDate(previous);
  const previousEndIso = previousEnd?.toISOString().slice(0, 10);

  if (previousEndIso && coverageIso > previousEndIso) {
    return current;
  }

  return previous;
}

export function payslipPeriodToAsOfDate(
  period: string | null | undefined,
): Date | null {
  const match = period?.match(PAYSLIP_PERIOD_PATTERN);

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;

  return new Date(Date.UTC(year, monthIndex + 1, 0, 12));
}

function periodLabel(asOf: Date): string {
  return new Intl.DateTimeFormat("en-TT", {
    month: "long",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  }).format(asOf);
}

function periodStartFromAsOf(asOf: Date): Date {
  return new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), 1, 12, 0, 0),
  );
}

function periodEndFromAsOf(asOf: Date): Date {
  return new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 0, 12, 0, 0),
  );
}

export function formatPayslipPeriodLabel(
  period: string | null | undefined,
): string | null {
  const asOf = payslipPeriodToAsOfDate(period);

  return asOf ? periodLabel(asOf) : null;
}

function frequencyLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/**
 * Apply secondary fixed bank allocations as employee deductions and build
 * the bank distribution (fixed secondaries + primary remainder).
 *
 * When configured fixed amounts exceed pay remaining after statutory
 * deductions, secondaries are satisfied in order until funds are exhausted,
 * remainder to primary is clamped at zero, and a warning is emitted.
 */
export function applyFixedBankAllocations(input: {
  availableAfterStatutory: number;
  accounts: PayslipBankAccountInput[];
}): {
  deductions: PayslipLineItem[];
  lines: PayslipBankLine[];
  primaryRemainder: number;
  warnings: string[];
} {
  const warnings: string[] = [];
  const primary = input.accounts.find((account) => account.isPrimary);
  const secondaries = input.accounts.filter((account) => !account.isPrimary);

  if (!primary) {
    warnings.push("No primary bank account marked for remainder.");
    return {
      deductions: [],
      lines: [],
      primaryRemainder: Math.max(0, input.availableAfterStatutory),
      warnings,
    };
  }

  let remainingCents = toCents(Math.max(0, input.availableAfterStatutory));
  const deductions: PayslipLineItem[] = [];
  const lines: PayslipBankLine[] = [];

  for (const account of secondaries) {
    const fixedCents = toCents(Math.max(0, account.amount ?? 0));
    if (fixedCents <= 0) {
      continue;
    }

    const paidCents = Math.min(fixedCents, remainingCents);
    remainingCents = subCents(remainingCents, paidCents);
    const paidAmount = fromCents(paidCents);

    deductions.push({
      code: "PAYMENT_ALLOCATION",
      label: paymentAllocationDeductionLabel({
        bankName: account.bankName,
        settlementMethod: account.settlementMethod,
      }),
      amount: paidAmount,
      detail: paymentAllocationDeductionDetail({
        accountNumber: account.accountNumber,
        settlementMethod: account.settlementMethod,
      }),
    });

    lines.push({
      bankName: account.bankName,
      accountNumberMasked: maskAccountNumber(account.accountNumber),
      amount: paidAmount,
      kind: "FIXED",
      accountType: account.accountType ?? null,
      settlementMethod: account.settlementMethod ?? "ACH",
    });
  }

  const fixedTotal = bankFixedAmountTotal(input.accounts);
  if (fixedTotal > input.availableAfterStatutory + Number.EPSILON) {
    warnings.push(
      `Secondary bank fixed amounts (${fixedTotal.toFixed(2)}) exceed pay remaining after statutory deductions (${input.availableAfterStatutory.toFixed(2)}). Primary remainder is zero.`,
    );
  }

  const primaryRemainder = fromCents(remainingCents);

  lines.push({
    bankName: primary.bankName,
    accountNumberMasked: maskAccountNumber(primary.accountNumber),
    amount: primaryRemainder,
    kind: "REMAINDER",
    accountType: primary.accountType ?? null,
    settlementMethod: primary.settlementMethod ?? "ACH",
  });

  return { deductions, lines, primaryRemainder, warnings };
}

/**
 * @deprecated Use {@link applyFixedBankAllocations} — fixed amounts are deductions.
 */
export function distributeNetToBanks(input: {
  netPay: number;
  accounts: PayslipBankAccountInput[];
}): { lines: PayslipBankLine[]; warnings: string[] } {
  const { lines, warnings } = applyFixedBankAllocations({
    availableAfterStatutory: input.netPay,
    accounts: input.accounts,
  });

  return { lines, warnings };
}

function resolvePayslipTd1(input: {
  claim: Td1ClaimInput | undefined;
  payeConfig: PayeTaxConfigInput | null;
  exemptFromPaye: boolean;
  periodEnd: Date;
  nis: NisContributionResult | null;
  cumulative: AssemblePayslipPreviewInput["cumulativePaye"];
  /** Weekly NIS for the rest of the year, when a bonus lifts this month's class. */
  usualNisWeekly?: number;
}): Td1Resolution | undefined {
  if (!input.claim || input.payeConfig == null) {
    return undefined;
  }

  if (input.exemptFromPaye) {
    return resolveAnnualTd1({
      claim: { ...input.claim, payeExempt: true },
      limits: limitsFromPayeConfig(input.payeConfig),
    });
  }

  const eligible =
    input.nis != null &&
    input.nis.category === "NORMAL" &&
    !input.nis.belowMinimum;
  const projected = projectEmployeeNisAnnual({
    taxYear: input.cumulative?.taxYear ?? input.periodEnd.getUTCFullYear(),
    periodEnd: input.periodEnd,
    employmentStart: input.cumulative?.employmentStartDate ?? null,
    employmentEnd: input.cumulative?.employmentEndDate ?? null,
    nisPaidBeforePeriod:
      (input.cumulative?.currentEmployerNisPaidYtd ?? 0) +
      (input.cumulative?.priorNisEmployeeYtd ?? 0),
    periodNisEmployee: eligible ? input.nis!.employeeMonthly : 0,
    employeeWeeklyRemaining: input.usualNisWeekly ?? (eligible ? input.nis!.employeeWeekly : 0),
  });

  return resolveAnnualTd1({
    claim: {
      ...input.claim,
      payeExempt: false,
      projectedEmployeeNisAnnual: projected.annualEmployeeNis,
    },
    limits: limitsFromPayeConfig(input.payeConfig),
  });
}

export function assemblePayslipPreview(
  input: AssemblePayslipPreviewInput,
): PayslipPreview {
  const asOf = input.asOf ?? new Date();
  const periodStart = input.periodStart ?? periodStartFromAsOf(asOf);
  const periodEnd = input.periodEnd ?? periodEndFromAsOf(asOf);
  const asOfIso = asOf.toISOString().slice(0, 10);
  const warnings: string[] = [
    ...input.readiness.blockingIssues,
    ...(input.readiness.softWarnings ?? []),
  ];
  const notes: string[] = [...PAYSLIP_PREVIEW_CAVEAT_NOTES];

  const earnings: PayslipLineItem[] = [];
  let baseSalaryCents = 0;
  let allowancesTotalCents = 0;
  let grossPayCents = 0;
  let monthlyTaxableEarningsCents = 0;
  let monthlyNisAssessableCents = 0;
  /** Unpaid leave taken off before tax: the NIS pay it removes (for NIS by contract). */
  let leaveOffNisCents = 0;
  let monthlyHealthEarningsCents = 0;
  /** Bonus lines, and pay that repeats every month: for a bonus counted once. */
  let bonusTaxableCents = 0;
  let usualMonthCents = 0;
  let monthlyNonTaxableCents = 0;
  let monthlyReimbursementCents = 0;

  for (const element of input.earnings) {
    const periodAmount = toMonthlyPeriodAmount(
      element.amount,
      element.frequency,
    );

    if (periodAmount <= 0 && element.source === "CONTRACT_ALLOWANCE") {
      continue;
    }

    const split = element.treatment
      ? classifyAllowancePeriod({
          ...element.treatment,
          amount: periodAmount,
          ...(input.travelLimit != null ? { travellingDispensationCeiling: input.travelLimit } : {}),
        })
      : null;
    if (split) {
      for (const warning of split.warnings) warnings.push(warning);
    }

    const payeCents = split
      ? toCents(split.payeTaxable)
      : element.isTaxable || element.source === "CONTRACT_SALARY"
        ? toCents(periodAmount)
        : 0;
    const nisCents = split
      ? toCents(split.nisAssessable)
      : element.isTaxable || element.source === "CONTRACT_SALARY"
        ? toCents(periodAmount)
        : 0;
    const healthCents = split
      ? toCents(split.healthEarnings)
      : element.isTaxable || element.source === "CONTRACT_SALARY"
        ? toCents(periodAmount)
        : 0;
    const reimbursementCents = split ? toCents(split.reimbursement) : 0;
    const exemptCents = split ? toCents(split.approvedExempt) : 0;

    const classificationDetail = split
      ? split.reimbursement > 0
        ? "Expense reimbursement"
        : split.payeTaxable > 0 && split.nonTaxable > 0
          ? `Approved exempt ${split.nonTaxable.toFixed(2)}; taxable excess ${split.payeTaxable.toFixed(2)}`
          : split.nonTaxable > 0
            ? "Non-taxable"
            : undefined
      : element.isTaxable
        ? undefined
        : "Non-taxable";

    earnings.push({
      label: element.label,
      amount: periodAmount,
      code:
        element.code ??
        (element.source === "CONTRACT_SALARY"
          ? "BASE_SALARY"
          : element.source === "CONTRACT_ALLOWANCE"
            ? "ALLOWANCE"
            : earningCode(element)),
      detail: element.detail
        ? element.detail
        : element.source === "CONTRACT_ALLOWANCE" &&
            element.frequency.toUpperCase() !== "MONTHLY"
          ? `${frequencyLabel(element.frequency)} → monthly equivalent`
          : classificationDetail,
      ...(exemptCents > 0 ? { approvedExempt: fromCents(exemptCents) } : {}),
      ...(split ? { td4Category: split.td4Category } : {}),
      ...(element.leavePayout ? { leavePayout: element.leavePayout } : {}),
      ...(element.backPay ? { backPay: element.backPay } : {}),
      ...(element.nisBenefit ? { nisBenefit: element.nisBenefit } : {}),
      ...(element.leaveCut ? { leaveCut: element.leaveCut } : {}),
    });

    const periodAmountCents = toCents(periodAmount);
    if (reimbursementCents > 0) {
      monthlyReimbursementCents = addCents(
        monthlyReimbursementCents,
        reimbursementCents,
      );
    } else {
      grossPayCents = addCents(grossPayCents, periodAmountCents);
    }
    monthlyTaxableEarningsCents = addCents(
      monthlyTaxableEarningsCents,
      payeCents,
    );
    if (element.code === "BONUS") bonusTaxableCents = addCents(bonusTaxableCents, payeCents);
    if (element.source !== "VARIABLE_EARNING" || element.code === "RECURRING_EARNING") {
      usualMonthCents = addCents(usualMonthCents, payeCents);
    }
    monthlyNisAssessableCents = addCents(monthlyNisAssessableCents, nisCents);
    if (element.code === "UNPAID_LEAVE" && nisCents < 0) {
      leaveOffNisCents = addCents(leaveOffNisCents, -nisCents);
    }
    monthlyHealthEarningsCents = addCents(
      monthlyHealthEarningsCents,
      healthCents,
    );
    monthlyNonTaxableCents = addCents(monthlyNonTaxableCents, exemptCents);
    if (element.source === "CONTRACT_SALARY") {
      baseSalaryCents = addCents(baseSalaryCents, periodAmountCents);
    } else if (element.source === "CONTRACT_ALLOWANCE" && reimbursementCents === 0) {
      allowancesTotalCents = addCents(allowancesTotalCents, periodAmountCents);
    }
  }

  const baseSalary = fromCents(baseSalaryCents);
  const allowancesTotal = fromCents(allowancesTotalCents);
  const grossPay = fromCents(grossPayCents);
  const monthlyTaxableEarnings = fromCents(monthlyTaxableEarningsCents);
  const monthlyNisAssessableEarnings = fromCents(monthlyNisAssessableCents);
  const monthlyHealthEarnings = fromCents(monthlyHealthEarningsCents);
  const monthlyNonTaxableEarnings = fromCents(monthlyNonTaxableCents);
  const monthlyReimbursements = fromCents(monthlyReimbursementCents);

  let nis: NisContributionResult | null = null;
  /** Set when normal NIS is due but no NIS classes cover the period. */
  let nisScheduleMissing: string | null = null;
  // Unknown is never treated as zero: rates that are missing stop the payslip.
  const ratesMissing: string[] = [];
  let nisSegmentContributions: NisCoverageSegmentResult[] = [];
  let paye: PayeContributionResult | null = null;
  let payeRefunded = 0;
  let health: HealthSurchargeResult | null = null;
  let td1Resolution: Td1Resolution | undefined;

  const exemptFromNis = input.exemptFromNis ?? false;
  const exemptFromPaye = input.exemptFromPaye ?? false;
  const exemptFromHealthSurcharge = input.exemptFromHealthSurcharge ?? false;

  if (
    monthlyTaxableEarnings > 0 ||
    monthlyNisAssessableEarnings > 0 ||
    monthlyHealthEarnings > 0
  ) {
    const calendarContributionWeeks = countMondaysInRange(
      periodStart,
      periodEnd,
    );
    const contributionWeeks =
      input.contributionCoverageRanges != null
        ? countWeeksCoveredByRanges(
            periodStart,
            periodEnd,
            input.contributionCoverageRanges,
            input.nisWeekMethod ?? "MONDAYS",
          )
        : calendarContributionWeeks;

    if (
      input.contributionCoverageRanges != null &&
      contributionWeeks < calendarContributionWeeks
    ) {
      notes.push(
        "Unpaid gap days excluded from NIS and Health contribution weeks.",
      );
    }

    if (input.nisClasses.length === 0 && monthlyNisAssessableEarnings > 0) {
      // Unknown is never treated as zero: no schedule means NIS can't be worked out.
      const eligibility = resolveNisEligibility({
        dateOfBirth: input.employee.dateOfBirth,
        asOf: periodEnd,
        exemptFromNis,
        receivingNisRetirementBenefit: input.receivingNisRetirementBenefit ?? false,
        categoryOverride: input.nisCategoryOverride,
        overrideEffectiveFrom: input.nisOverrideEffectiveFrom,
        overrideEffectiveTo: input.nisOverrideEffectiveTo,
        eligibilityConfig: input.nisEligibilityConfig,
      });
      if (eligibility.category === "NORMAL") {
        nisScheduleMissing = `No NIS classes cover ${formatDisplayDate(periodEnd.toISOString().slice(0, 10))}, so NIS can't be worked out. Add the NIB schedule in Settings → Statutory rates → NIS classes.`;
      }
    }
    if (input.nisClasses.length > 0) {
      if (
        input.nisCoverageSegments != null &&
        input.nisCoverageSegments.length > 0
      ) {
        const segmentTaxableTotal = roundToCents(
          input.nisCoverageSegments.reduce(
            (sum, segment) => sum + Math.max(0, segment.taxableEarnings),
            0,
          ),
        );
        // Unpaid leave taken off before tax lowers each contract's NIS pay,
        // in proportion, so the class is picked from what is paid.
        const leaveOff = fromCents(leaveOffNisCents);
        const leaveShare =
          leaveOff > 0 && segmentTaxableTotal > 0
            ? Math.max(0, (segmentTaxableTotal - leaveOff) / segmentTaxableTotal)
            : 1;
        const segments =
          leaveShare === 1
            ? input.nisCoverageSegments
            : input.nisCoverageSegments.map((segment) => ({
                ...segment,
                taxableEarnings: roundToCents(Math.max(0, segment.taxableEarnings) * leaveShare),
              }));
        const extraTaxable = roundToCents(
          Math.max(0, monthlyNisAssessableEarnings - segmentTaxableTotal * leaveShare),
        );
        const bySegment = computeNisByCoverageSegments({
          periodStart,
          periodEnd,
          segments,
          extraTaxable,
          classes: input.nisClasses,
          classZRates: input.classZRates ?? [],
          dateOfBirth: input.employee.dateOfBirth,
          asOf: periodEnd,
          exemptFromNis,
          receivingNisRetirementBenefit:
            input.receivingNisRetirementBenefit ?? false,
          categoryOverride: input.nisCategoryOverride,
          overrideEffectiveFrom: input.nisOverrideEffectiveFrom,
          overrideEffectiveTo: input.nisOverrideEffectiveTo,
          eligibilityConfig: input.nisEligibilityConfig,
          weekMethod: input.nisWeekMethod ?? "MONDAYS",
          classBasis: input.nisClassBasis ?? "PERIOD_PAY",
        });
        nis = bySegment.aggregate;
        nisSegmentContributions = bySegment.segments;
        if (bySegment.mixedClasses) {
          notes.push(
            "NIS by contract period (mixed classes) — each period uses its own earnings class.",
          );
        } else if (input.nisCoverageSegments.length > 1) {
          notes.push(
            "NIS by contract period — contribution class from each period’s earnings.",
          );
        }
      } else {
        nis = computeEmployeeNisStatutory({
          monthlySalary: nisClassEarnings(monthlyNisAssessableEarnings, contributionWeeks, input.nisClassBasis),
          classes: input.nisClasses,
          classZRates: input.classZRates ?? [],
          weeksInPeriod: contributionWeeks,
          dateOfBirth: input.employee.dateOfBirth,
          asOf: periodEnd,
          exemptFromNis,
          receivingNisRetirementBenefit:
            input.receivingNisRetirementBenefit ?? false,
          categoryOverride: input.nisCategoryOverride,
          overrideEffectiveFrom: input.nisOverrideEffectiveFrom,
          overrideEffectiveTo: input.nisOverrideEffectiveTo,
          eligibilityConfig: input.nisEligibilityConfig,
        });
      }
      if (nis.category === "EXEMPT" && exemptFromNis) {
        notes.push(
          "NIS exempt (employee opt-out) — no employee or employer contribution.",
        );
      }
      if (nis.transitionAlert) {
        warnings.push(nis.transitionAlert);
      }
      if (
        !exemptFromNis &&
        !input.employee.dateOfBirth &&
        nis.category === "NORMAL"
      ) {
        warnings.push(
          "Employee date of birth is not set — NIS Class Z age rules and exemptions cannot be applied.",
        );
      }
      if (nis.category === "CLASS_Z") {
        notes.push(
          `NIS Class Z — employee $0.00; employer injury coverage ${nis.classZEmployerMonthly.toFixed(2)} (${nis.classZEmployerWeekly.toFixed(2)}/wk × ${nis.weeksInPeriod}).`,
        );
        if (nis.classZOverrideApplied) {
          notes.push(
            `Class Z override applied — calculated ${nis.classZCalculatedEmployerMonthly.toFixed(2)}, applied ${nis.classZEmployerMonthly.toFixed(2)}.`,
          );
        }
      }
    } else if (exemptFromNis) {
      notes.push(
        "NIS exempt (employee opt-out) — no employee or employer contribution.",
      );
    } else {
      warnings.push(nisScheduleMissing ?? "No active NIS earnings classes configured.");
    }

    // Pay rules: a bonus counted once. The month without it gives the usual
    // NIS, so one bonus doesn't lift the NIS expected for the rest of the year.
    const bonusOnce =
      input.bonusTax === "COUNT_ONCE" && !exemptFromPaye ? fromCents(Math.max(0, bonusTaxableCents)) : 0;
    const usualNis =
      bonusOnce > 0
        ? assemblePayslipPreview({
            ...input,
            earnings: input.earnings.filter((element) => element.code !== "BONUS"),
            bonusTax: "AS_MONTHLY_PAY",
          }).nis
        : nis;
    const usualNisContributes = usualNis != null && usualNis.category === "NORMAL" && !usualNis.belowMinimum;
    const usualTaxableEarnings = roundToCents(monthlyTaxableEarnings - bonusOnce);

    td1Resolution = resolvePayslipTd1({
      claim: input.td1Claim,
      payeConfig: input.payeConfig,
      exemptFromPaye,
      periodEnd,
      nis,
      cumulative: input.cumulativePaye,
      ...(bonusOnce > 0 ? { usualNisWeekly: usualNisContributes ? usualNis.employeeWeekly : 0 } : {}),
    });

    if (exemptFromPaye) {
      notes.push("PAYE exempt (employee opt-out) — no income tax deducted.");
      if (td1Resolution) {
        notes.push(...td1Resolution.warnings);
      }
    } else if (input.payeConfig != null) {
      const cumulative = input.cumulativePaye;
      const taxYear =
        cumulative?.taxYear ??
        periodEnd.getUTCFullYear();
      const useTaxYearProjection =
        cumulative != null &&
        (cumulative.enabled ||
          shouldUseTaxYearPeriodPaye({
            taxCalculationMethod: cumulative.enabled
              ? "STANDARD_CUMULATIVE"
              : "STANDARD_NON_CUMULATIVE",
            cumulativeCalculationEnabled: cumulative.enabled,
            employmentStartDate: cumulative.employmentStartDate,
            taxYear,
            midYearPaye: input.midYearPaye,
          }));
      // Pay rules: before any NIS is paid this year, count the weekly NIS for
      // 52 weeks (as before) or for the Mondays employed this year.
      const nisEstimateWeeks =
        input.nisEstimate === "WEEKS_EMPLOYED" && cumulative
          ? projectEmployeeNisAnnual({
              taxYear,
              periodEnd,
              employmentStart: cumulative.employmentStartDate ?? null,
              employmentEnd: cumulative.employmentEndDate ?? null,
            }).weeksInEmployment
          : 52;

      if (useTaxYearProjection && cumulative) {
        const taxYearPaye = computeTaxYearPeriodPaye({
          taxYear,
          periodStart,
          periodEnd,
          employmentStartDate: cumulative.employmentStartDate ?? null,
          employmentEndDate: cumulative.employmentEndDate ?? null,
          config: input.payeConfig,
          personalAllowanceOverride: cumulative.personalAllowanceOverride,
          periodTaxableEarnings: usualTaxableEarnings,
          oneOffTaxable: bonusOnce,
          currentEmployerTaxableYtdBefore: cumulative.currentEmployerTaxableYtd,
          currentEmployerPayePaidYtdBefore: cumulative.currentEmployerPayePaidYtd,
          priorTaxableYtd: cumulative.priorTaxableYtd,
          priorPayePaidYtd: cumulative.priorPayePaidYtd,
          previousEmploymentStatus: cumulative.previousEmploymentStatus,
          recognizePriorEmployment:
            cumulative.recognizePriorEmployment ??
            (cumulative.priorTaxableYtd > 0 || cumulative.priorPayePaidYtd > 0),
          employeeNisWeekly: usualNis?.employeeWeekly ?? 0,
          nisEstimateWeeks,
          nisEmployeePaidYtdBefore:
            cumulative.currentEmployerNisPaidYtd +
            cumulative.priorNisEmployeeYtd,
          periodNisEmployee: usualNis && !usualNis.belowMinimum ? usualNis.employeeMonthly : 0,
          otherApprovedDeductionsAnnual: input.td1OtherApprovedAnnual ?? 0,
          priorOtherApprovedYtd: cumulative.priorOtherApprovedYtd,
          td1Submitted: cumulative.td1Submitted,
          birDirectionPresent: cumulative.birDirectionPresent,
          td1: td1Resolution,
        });
        paye = taxYearPaye;
        notes.push(
          `Tax-year PAYE · ${taxYearPaye.remainingPeriodsIncludingThis} period${taxYearPaye.remainingPeriodsIncludingThis === 1 ? "" : "s"} remaining (incl. this) · estimated annual taxable ${taxYearPaye.projectedAnnualTaxable.toFixed(2)} · annual tax ${taxYearPaye.annualTax.toFixed(2)} − paid ${taxYearPaye.payePaidYtdBefore.toFixed(2)} → ${taxYearPaye.periodPaye.toFixed(2)}.`,
        );
        if (taxYearPaye.explain.employmentStartUsed) {
          notes.push(
            `Employment start used for estimate: ${taxYearPaye.explain.employmentStartUsed} (months before hire are not annualized).`,
          );
        }
        for (const warning of taxYearPaye.warnings) {
          warnings.push(warning);
        }
        if (taxYearPaye.payePositionStatus !== "NORMAL") {
          notes.push(`PAYE position: ${taxYearPaye.payePositionStatus}.`);
        }
        if (input.payeRefund === "IN_PAYROLL") {
          const refund = payeRefundThisPeriod(taxYearPaye);
          if (refund > 0) {
            const refunded: typeof taxYearPaye = { ...taxYearPaye, monthlyPaye: -refund, periodPaye: -refund };
            paye = refunded;
            payeRefunded = refund;
            for (let index = 0; index < warnings.length; index += 1) {
              warnings[index] = warnings[index]!.replace(
                "Pay rules (Settings → Statutory rates) decide whether it is refunded in payroll.",
                `Pay rules refund it in payroll: ${refund.toFixed(2)} this period.`,
              );
            }
            notes.push(
              `PAYE refund ${refund.toFixed(2)}: ${(-taxYearPaye.remainingTaxLiability).toFixed(2)} taken too much this year, given back over ${taxYearPaye.remainingPeriodsIncludingThis} period${taxYearPaye.remainingPeriodsIncludingThis === 1 ? "" : "s"} (Pay rules).`,
            );
          }
        }
      } else if (cumulative?.enabled) {
        const cumulativePaye = computeCumulativePayeContribution({
          periodTaxableEarnings: monthlyTaxableEarnings,
          currentEmployerTaxableYtd: cumulative.currentEmployerTaxableYtd,
          currentEmployerPayePaidYtd: cumulative.currentEmployerPayePaidYtd,
          priorTaxableYtd: cumulative.priorTaxableYtd,
          priorPayePaidYtd: cumulative.priorPayePaidYtd,
          monthsElapsed: cumulative.monthsElapsed,
          config: input.payeConfig,
          employeeNisWeekly: nis?.employeeWeekly ?? 0,
          nisEstimateWeeks,
          nisEmployeePaidYtdBefore:
            cumulative.currentEmployerNisPaidYtd +
            cumulative.priorNisEmployeeYtd,
          periodNisEmployee: nis && !nis.belowMinimum ? nis.employeeMonthly : 0,
          otherApprovedDeductionsAnnual: input.td1OtherApprovedAnnual ?? 0,
          priorOtherApprovedYtd: cumulative.priorOtherApprovedYtd,
          td1: td1Resolution,
        });
        paye = cumulativePaye;
        notes.push(
          `Cumulative PAYE · ${cumulative.monthsElapsed} month${cumulative.monthsElapsed === 1 ? "" : "s"} elapsed · tax to date ${cumulativePaye.taxToDate.toFixed(2)} − paid ${cumulativePaye.payePaidYtdBefore.toFixed(2)}.`,
        );
        if (input.payeRefund === "IN_PAYROLL") {
          const refund = payeRefundThisPeriod(cumulativePaye);
          if (refund > 0) {
            const refunded: typeof cumulativePaye = { ...cumulativePaye, monthlyPaye: -refund, periodPaye: -refund };
            paye = refunded;
            payeRefunded = refund;
            notes.push(`PAYE refund ${refund.toFixed(2)}: taken too much this year, given back in this pay (Pay rules).`);
          }
        }
      } else {
        paye = computePayeContribution({
          monthlyTaxableEarnings: usualTaxableEarnings,
          config: input.payeConfig,
          employeeNisWeekly: usualNis?.employeeWeekly ?? 0,
          otherApprovedDeductionsAnnual: input.td1OtherApprovedAnnual ?? 0,
          td1: td1Resolution,
        });
        if (bonusOnce > 0) {
          const prior = cumulative?.recognizePriorEmployment ? cumulative.priorTaxableYtd : 0;
          paye = addBonusTax({
            usual: paye,
            config: input.payeConfig,
            bonus: bonusOnce,
            yearWithout: yearPayWithoutBonus({
              taxableBefore: (cumulative?.currentEmployerTaxableYtd ?? 0) + prior,
              taxableThisMonth: usualTaxableEarnings,
              usualMonth: fromCents(usualMonthCents),
              month: periodEnd.getUTCMonth() + 1,
              monthsPaidBefore: prior > 0 ? null : cumulative?.monthsPaidBefore === undefined ? 0 : cumulative.monthsPaidBefore,
            }),
          });
        }
      }
    } else {
      const missing = `No PAYE rates cover ${formatDisplayDate(periodEnd.toISOString().slice(0, 10))}, so PAYE can't be worked out. Add them in Settings → Statutory rates → PAYE.`;
      warnings.push(missing);
      if (monthlyTaxableEarnings > 0 && input.statutoryOverrides?.payeAmount == null && !input.td1Claim?.payeExempt) ratesMissing.push(missing);
    }

    if (input.healthConfig != null) {
      health = computeHealthSurcharge({
        config: input.healthConfig,
        monthlyEarnings: monthlyHealthEarnings,
        dateOfBirth: input.employee.dateOfBirth,
        pensionOnlyIncome: input.pensionOnlyIncome ?? false,
        exemptFromHealthSurcharge,
        asOf,
        weeksInPeriod: contributionWeeks,
      });

      if (!exemptFromHealthSurcharge && !input.employee.dateOfBirth) {
        warnings.push(
          "Employee date of birth is not set — Health Surcharge age exemptions cannot be applied.",
        );
      }
    } else {
      const missing = `No Health Surcharge rates cover ${formatDisplayDate(periodEnd.toISOString().slice(0, 10))}, so it can't be worked out. Add them in Settings → Statutory rates → Health Surcharge.`;
      warnings.push(missing);
      if (monthlyHealthEarnings > 0 && !exemptFromHealthSurcharge && !input.pensionOnlyIncome && input.statutoryOverrides?.healthSurchargeAmount == null) ratesMissing.push(missing);
    }
  } else if (input.earnings.length === 0) {
    warnings.push("No earnings available to calculate a payslip.");
  }

  const deductions: PayslipLineItem[] = [];

  if (nis && nis.category === "NORMAL" && !nis.belowMinimum) {
    const contributingSegments = nisSegmentContributions.filter(
      (row) =>
        row.weeksInPeriod > 0 &&
        row.contribution.category === "NORMAL" &&
        !row.contribution.belowMinimum,
    );
    const mixedPeriodRates =
      contributingSegments.length > 1 &&
      new Set(
        contributingSegments.map((row) => row.contribution.employeeWeekly),
      ).size > 1;
    const periodBreakdownDetail = contributingSegments
      .map(
        (row) =>
          `${row.contribution.employeeWeekly.toFixed(2)}×${row.weeksInPeriod}`,
      )
      .join(" + ");
    deductions.push({
      label: "NIS (employee)",
      code: "NIS_EMPLOYEE",
      amount: nis.employeeMonthly,
      detail: mixedPeriodRates
        ? periodBreakdownDetail
        : `Class ${nis.classCode} · ${nis.employeeWeekly.toFixed(2)}/wk × ${nis.weeksInPeriod}`,
    });
  } else if (nis?.category === "CLASS_Z") {
    notes.push("NIS employee contribution: $0.00 (Class Z).");
  } else if (nis?.belowMinimum) {
    notes.push("NIS: earnings below Class I floor — no employee contribution.");
  }

  if (paye) {
    const taxYearMethod =
      paye && "method" in paye && paye.method === "TAX_YEAR_PROJECTION";
    const cumulativeEnabled = input.cumulativePaye?.enabled === true;
    const bonusTax =
      paye.bonusPaye != null && paye.usualPaye != null
        ? { bonus: paye.bonusPaye, usual: paye.usualPaye }
        : null;
    if (bonusTax) {
      notes.push(
        `Bonus counted once for PAYE (Pay rules) · tax on the bonus ${bonusTax.bonus.toFixed(2)}, on the usual pay ${bonusTax.usual.toFixed(2)}.`,
      );
    }
    deductions.push({
      label: "PAYE (income tax)",
      code: "PAYE",
      amount: paye.monthlyPaye,
      detail: payeRefunded > 0
        ? `${PAYE_REFUND_LINE_TEXT} (${payeRefunded.toFixed(2)})`
        : bonusTax
        ? `Usual pay ${bonusTax.usual.toFixed(2)} + bonus ${bonusTax.bonus.toFixed(2)}`
        : taxYearMethod
        ? `Tax-year estimate ${paye.monthlyPaye.toFixed(2)}`
        : cumulativeEnabled
          ? `Cumulative period tax ${paye.monthlyPaye.toFixed(2)}`
          : `Annual tax ${paye.annualTax.toFixed(2)} ÷ 12`,
      ...(paye.td1?.disclosure
        ? { disclosure: paye.td1.disclosure }
        : {}),
    });
  } else if (exemptFromPaye && td1Resolution?.disclosure === TD1_TAX_EXEMPT_LINE) {
    deductions.push({
      label: "PAYE (income tax)",
      code: "PAYE",
      amount: 0,
      disclosure: TD1_TAX_EXEMPT_LINE,
    });
  }

  if (health && !health.exempt) {
    deductions.push({
      label: "Health Surcharge",
      code: "HEALTH_SURCHARGE",
      amount: health.periodAmount,
      detail: `Standard ${health.weeklyAmount.toFixed(2)}/wk × ${health.weeksInPeriod}`,
    });
  } else if (health?.exempt) {
    notes.push(
      `Health Surcharge exempt (${(health.exemptionReason ?? "unknown").replaceAll("_", " ").toLowerCase()}).`,
    );
  }

  const overrides = input.statutoryOverrides;
  if (overrides) {
    if (overrides.payeAmount != null && Number.isFinite(overrides.payeAmount)) {
      const idx = deductions.findIndex((line) => line.label === "PAYE (income tax)");
      const amount = roundToCents(Math.max(0, overrides.payeAmount));
      if (idx >= 0) {
        deductions[idx] = {
          ...deductions[idx],
          amount,
          detail: `Override${overrides.reason ? ` · ${overrides.reason}` : ""}`,
        };
      } else {
        deductions.push({
          label: "PAYE (income tax)",
          code: "PAYE",
          amount,
          detail: `Override${overrides.reason ? ` · ${overrides.reason}` : ""}`,
        });
      }
      notes.push("PAYE amount overridden for this period.");
      const tooHigh = handSetPayeWarning({ amount, paye, exempt: exemptFromPaye });
      if (tooHigh) warnings.push(tooHigh);
    }
    if (
      overrides.nisEmployeeAmount != null &&
      Number.isFinite(overrides.nisEmployeeAmount)
    ) {
      const idx = deductions.findIndex((line) => line.label === "NIS (employee)");
      const amount = roundToCents(Math.max(0, overrides.nisEmployeeAmount));
      if (idx >= 0) {
        deductions[idx] = {
          ...deductions[idx],
          amount,
          detail: `Override${overrides.reason ? ` · ${overrides.reason}` : ""}`,
        };
      } else if (amount > 0) {
        deductions.push({
          label: "NIS (employee)",
          code: "NIS_EMPLOYEE",
          amount,
          detail: `Override${overrides.reason ? ` · ${overrides.reason}` : ""}`,
        });
      }
      notes.push("NIS employee amount overridden for this period.");
    }
    if (
      overrides.nisClassZAmount != null &&
      Number.isFinite(overrides.nisClassZAmount) &&
      nis?.category === "CLASS_Z"
    ) {
      const amount = roundToCents(Math.max(0, overrides.nisClassZAmount));
      nis = {
        ...nis,
        classZEmployerMonthly: amount,
        classZOverrideApplied: amount !== nis.classZCalculatedEmployerMonthly,
        totalMonthly: amount,
      };
      notes.push("NIS Class Z employer amount overridden for this period.");
    }
    if (
      overrides.nisEmployerAmount != null &&
      Number.isFinite(overrides.nisEmployerAmount) &&
      nis?.category === "NORMAL"
    ) {
      const amount = roundToCents(Math.max(0, overrides.nisEmployerAmount));
      if (nis) {
        nis = {
          ...nis,
          employerMonthly: amount,
          totalMonthly: roundToCents(nis.employeeMonthly + amount),
        };
      }
      notes.push("NIS employer amount overridden for this period.");
    }
    if (
      overrides.healthSurchargeAmount != null &&
      Number.isFinite(overrides.healthSurchargeAmount)
    ) {
      const idx = deductions.findIndex(
        (line) => line.label === "Health Surcharge",
      );
      const amount = roundToCents(Math.max(0, overrides.healthSurchargeAmount));
      if (idx >= 0) {
        deductions[idx] = {
          ...deductions[idx],
          amount,
          detail: `Override${overrides.reason ? ` · ${overrides.reason}` : ""}`,
        };
      } else if (amount > 0) {
        deductions.push({
          label: "Health Surcharge",
          code: "HEALTH_SURCHARGE",
          amount,
          detail: `Override${overrides.reason ? ` · ${overrides.reason}` : ""}`,
        });
      }
      notes.push("Health Surcharge amount overridden for this period.");
    }
  }

  if (input.taxCalcNotes?.length) {
    notes.push(...input.taxCalcNotes);
  }
  if (input.taxTreatmentNotes?.length) {
    notes.push(...input.taxTreatmentNotes);
  }

  // Pay rules may limit loans and other deductions: they take what is left
  // within the limit, in order, after everything that is always taken.
  const inputDeductions = (input.deductions ?? [])
    .filter((deduction) => deduction.amount !== 0 && Number.isFinite(deduction.amount))
    .map((deduction) => ({ ...deduction, code: deduction.code ?? deductionCode(deduction) }));
  const limitOn = input.deductionLimit != null && input.deductionLimit.deductionLimit !== "NONE";
  const isLimited = (code: string) => limitOn && LIMITED_DEDUCTION_CODES.has(code);
  const alwaysTaken = sumMoney(
    ...deductions.map((line) => line.amount),
    ...inputDeductions.filter((deduction) => !isLimited(deduction.code)).map((deduction) => roundToCents(deduction.amount)),
  );
  const room = limitOn ? deductionRoom(input.deductionLimit!, fromCents(subCents(toCents(grossPay), toCents(alwaysTaken)))) : null;
  const limitedLines = inputDeductions.filter((deduction) => isLimited(deduction.code));
  const taken = takeWithinRoom(
    limitedLines.map((deduction) => roundToCents(deduction.amount)),
    room,
  );
  const takenByLine = new Map(limitedLines.map((deduction, index) => [deduction, taken[index]!]));
  const recurringTaken: Record<string, number> = {};
  for (const deduction of inputDeductions) {
    const wanted = roundToCents(deduction.amount);
    const amount = takenByLine.get(deduction) ?? wanted;
    if (deduction.recurringItemId && limitOn) {
      recurringTaken[deduction.recurringItemId] = roundToCents((recurringTaken[deduction.recurringItemId] ?? 0) + amount);
    }
    if (amount < wanted) {
      warnings.push(
        `${deduction.label}: ${(wanted - amount).toFixed(2)} not taken this period (Pay rules limit on deductions).`,
      );
    }
    if (amount === 0) continue;
    deductions.push({
      label: deduction.label,
      amount,
      code: deduction.code,
      ...(deduction.nisBenefit ? { nisBenefit: deduction.nisBenefit } : {}),
      ...(deduction.leaveCut ? { leaveCut: deduction.leaveCut } : {}),
      detail:
        amount < wanted
          ? [deduction.detail, `${amount.toFixed(2)} of ${wanted.toFixed(2)} taken: limit on deductions`].filter(Boolean).join(" · ")
          : deduction.detail,
    });
  }

  const statutoryDeductionsTotal = sumMoney(
    ...deductions.map((line) => line.amount),
  );
  const availableAfterStatutory = fromCents(
    subCents(toCents(grossPay), toCents(statutoryDeductionsTotal)),
  );

  let bankDistribution: PayslipBankLine[] | null = null;

  if (input.paymentMethod === "BANK_TRANSFER" && input.bankAccounts.length > 0) {
    if (input.postNetSplitEnabled) {
      const instructions = input.bankAccounts.map((account, index) => {
        const kind =
          account.allocationKind ??
          (account.isPrimary
            ? ("REMAINDER" as const)
            : account.percentage != null && account.percentage > 0
              ? ("PERCENTAGE" as const)
              : ("FIXED" as const));
        return {
          bankName: account.bankName,
          accountNumber: account.accountNumber,
          fixedAmount: kind === "FIXED" ? account.amount : null,
          percentage: kind === "PERCENTAGE" ? (account.percentage ?? null) : null,
          kind,
          priority: account.priority ?? index,
          accountType: account.accountType ?? null,
        };
      });
      const allocated = applyPostNetBankAllocations({
        availableAfterStatutory,
        accounts: instructions,
      });
      if (!allocated.ok) {
        warnings.push(allocated.error ?? "Post-net bank allocation failed.");
      } else {
        bankDistribution = allocated.lines;
        warnings.push(...allocated.warnings);
      }
    } else {
      const allocated = applyFixedBankAllocations({
        availableAfterStatutory,
        accounts: input.bankAccounts,
      });
      deductions.push(...allocated.deductions);
      bankDistribution = allocated.lines;
      warnings.push(...allocated.warnings);
    }
  } else if (input.paymentMethod === "BANK_TRANSFER") {
    warnings.push("No bank accounts on file for net pay distribution.");
  }

  const totalDeductions = sumMoney(...deductions.map((line) => line.amount));
  const netSalary = fromCents(subCents(toCents(grossPay), toCents(totalDeductions)));
  const netPay = fromCents(
    addCents(toCents(netSalary), toCents(monthlyReimbursements)),
  );
  if (monthlyReimbursements > 0) {
    notes.push(
      `Expense reimbursements of ${monthlyReimbursements.toFixed(2)} are included in the payment and are not employment income.`,
    );
  }

  const employerContributions: PayslipLineItem[] = [];
  if (nis?.category === "CLASS_Z" && nis.classZEmployerMonthly > 0) {
    employerContributions.push({
      label: "NIS Class Z (employer)",
      code: "NIS_CLASS_Z",
      amount: nis.classZEmployerMonthly,
      detail: `Class Z · ${nis.classZEmployerWeekly.toFixed(2)}/wk × ${nis.weeksInPeriod} · employer injury — not deducted from net`,
    });
  } else if (nis && nis.category === "NORMAL" && !nis.belowMinimum) {
    const contributingSegments = nisSegmentContributions.filter(
      (row) =>
        row.weeksInPeriod > 0 &&
        row.contribution.category === "NORMAL" &&
        !row.contribution.belowMinimum,
    );
    const mixedPeriodRates =
      contributingSegments.length > 1 &&
      new Set(
        contributingSegments.map((row) => row.contribution.employerWeekly),
      ).size > 1;
    const periodBreakdownDetail = contributingSegments
      .map(
        (row) =>
          `${row.contribution.employerWeekly.toFixed(2)}×${row.weeksInPeriod}`,
      )
      .join(" + ");
    employerContributions.push({
      label: "NIS (employer)",
      code: "NIS_EMPLOYER",
      amount: nis.employerMonthly,
      detail: mixedPeriodRates
        ? `${periodBreakdownDetail} · informational — not deducted from net`
        : `Class ${nis.classCode} · informational — not deducted from net`,
    });
  }

  // Deduplicate warnings while preserving order.
  const uniqueWarnings = [...new Set(warnings)];

  return {
    ...(input.sickPay && input.sickPay.length > 0 ? { sickPay: input.sickPay } : {}),
    employee: {
      id: input.employee.id,
      employeeNumber: input.employee.employeeNumber,
      displayName: input.employee.displayName,
      nisNumber: input.employee.nisNumber?.trim() || null,
      birNumber: input.employee.birNumber?.trim() || null,
    },
    period: {
      label: periodLabel(asOf),
      asOf: asOfIso,
      payFrequency: frequencyLabel(input.payFrequency),
      paymentMethod: frequencyLabel(input.paymentMethod),
    },
    currency: input.currency,
    earnings,
    baseSalary,
    allowancesTotal,
    grossPay,
    monthlyTaxableEarnings,
    monthlyNisAssessableEarnings,
    monthlyNonTaxableEarnings,
    monthlyReimbursements,
    deductions,
    totalDeductions,
    netPay,
    ...(limitOn ? { recurringTaken } : {}),
    employerContributions,
    bankDistribution,
    nis,
    nisSegmentContributions,
    paye,
    health,
    readiness: nisScheduleMissing || ratesMissing.length > 0
      ? { ...input.readiness, isReady: false, blockingIssues: [...input.readiness.blockingIssues, ...(nisScheduleMissing ? [nisScheduleMissing] : []), ...ratesMissing] }
      : input.readiness,
    warnings: uniqueWarnings,
    notes,
    contractPeriods: [],
    unpaidGapDays: 0,
  };
}
