/**
 * Freeze / restore payslip preview payloads for pay-run posting.
 * Posted payslips must not recalculate from live master data.
 */

import type { PayslipDocumentMeta } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { sumMoney } from "@/src/modules/payroll/lib/money";
import {
  maskAccountNumber,
  type PayslipBankLine,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";

export type PayslipStatutorySnapshot = {
  /** Period date used to resolve schedules (YYYY-MM-DD). */
  asOf?: string | null;
  /** Calendar tax year for the calculation. */
  taxYear?: number | null;
  countryCode?: string | null;
  currencyCode?: string | null;
  payeConfigId: string | null;
  payeVersionLabel: string | null;
  payeEffectiveFrom: string | null;
  payeTaxYear?: number | null;
  payeSourceReference?: string | null;
  healthConfigId: string | null;
  healthVersionLabel: string | null;
  healthEffectiveFrom: string | null;
  nisVersionLabel: string | null;
  nisEffectiveFrom: string | null;
  nisClassCount: number;
  /** Class Z schedule used (optional: absent on payslips calculated before it was recorded). */
  nisClassZVersionLabel?: string | null;
  nisClassZEffectiveFrom?: string | null;
  /**
   * TD1 actually used for this payslip. Absent on slips posted before it
   * was recorded — do not reconstruct it from current rates.
   */
  td1?: {
    incomeYear: number;
    taxMode: string;
    td1Status: string;
    personalAllowance: number;
    annualAllowableNis: number;
    otherEligibleDeductions: number;
    totalAnnualTd1Applied: number;
    taxCredits: number;
    taxableEarnings: number;
    chargeableIncome: number;
    payeDeducted: number;
    methodology: string;
    disclosure: string | null;
  } | null;
  /** Prior-employer YTD pin (Phase 3; applied in Phase 4 cumulative). */
  priorEmployment?: {
    taxableIncomeYtd: number;
    payeDeductedYtd: number;
    recordCount: number;
    allVerified: boolean;
  } | null;
};

export type PayslipSnapshotPayload = {
  version: 1 | 2;
  payslip: PayslipPreview;
  meta: PayslipDocumentMeta;
  /** Present on version 2+ — pins statutory config used at calculation time. */
  statutory?: PayslipStatutorySnapshot;
};

export type PayslipSnapshotTotals = {
  currency: string;
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  baseSalary: number;
  allowancesTotal: number;
  monthlyTaxableEarnings: number;
  employeeNumber: string;
  employeeName: string;
  nisNumber: string | null;
  birNumber: string | null;
  jobTitle: string | null;
  departmentName: string | null;
  payFrequency: string;
  paymentMethod: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPayslipLineItem(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.label === "string" &&
    typeof value.amount === "number" &&
    (value.detail === undefined || typeof value.detail === "string") &&
    (value.disclosure === undefined || typeof value.disclosure === "string") &&
    (value.approvedExempt === undefined || typeof value.approvedExempt === "number") &&
    (value.td4Category === undefined || typeof value.td4Category === "string") &&
    (value.code === undefined || typeof value.code === "string")
  );
}

function isPayslipBankLine(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const hasMasked =
    typeof value.accountNumberMasked === "string" &&
    value.accountNumberMasked.length > 0;
  const hasPlain =
    typeof value.accountNumber === "string" && value.accountNumber.length > 0;

  return (
    typeof value.bankName === "string" &&
    (hasMasked || hasPlain) &&
    (value.accountNumber === undefined ||
      typeof value.accountNumber === "string") &&
    (value.accountNumberMasked === undefined ||
      typeof value.accountNumberMasked === "string") &&
    typeof value.amount === "number" &&
    (value.kind === "FIXED" ||
      value.kind === "PERCENTAGE" ||
      value.kind === "REMAINDER")
  );
}

/** Drop plaintext account numbers from bank lines; derive mask when needed. */
function redactPayslipBankLine(value: Record<string, unknown>): PayslipBankLine {
  const plaintext =
    typeof value.accountNumber === "string" ? value.accountNumber : undefined;
  const existingMasked =
    typeof value.accountNumberMasked === "string"
      ? value.accountNumberMasked
      : undefined;

  const derivedMasked = plaintext ? maskAccountNumber(plaintext) : "";
  const accountNumberMasked =
    existingMasked && existingMasked.length > 0
      ? existingMasked
      : derivedMasked.length > 0
        ? derivedMasked
        : "••••";

  return {
    bankName: value.bankName as string,
    accountNumberMasked,
    amount: value.amount as number,
    kind: value.kind as PayslipBankLine["kind"],
    ...(typeof value.accountType === "string" || value.accountType === null
      ? { accountType: value.accountType as string | null }
      : {}),
    ...(value.settlementMethod === "MANUAL" || value.settlementMethod === "ACH"
      ? { settlementMethod: value.settlementMethod }
      : {}),
  };
}

function redactPayslipPreview(payslip: PayslipPreview): PayslipPreview {
  if (!payslip.bankDistribution) {
    return payslip;
  }

  return {
    ...payslip,
    bankDistribution: payslip.bankDistribution.map((line) =>
      redactPayslipBankLine(line as unknown as Record<string, unknown>),
    ),
  };
}

function isPayslipPreview(value: unknown): value is PayslipPreview {
  if (!isRecord(value)) {
    return false;
  }

  if (!isRecord(value.employee) || !isRecord(value.period)) {
    return false;
  }

  if (
    typeof value.employee.id !== "string" ||
    typeof value.employee.employeeNumber !== "string" ||
    typeof value.employee.displayName !== "string"
  ) {
    return false;
  }

  if (
    typeof value.period.label !== "string" ||
    typeof value.currency !== "string" ||
    typeof value.grossPay !== "number" ||
    typeof value.totalDeductions !== "number" ||
    typeof value.netPay !== "number" ||
    !Array.isArray(value.earnings) ||
    !Array.isArray(value.deductions) ||
    !value.earnings.every(isPayslipLineItem) ||
    !value.deductions.every(isPayslipLineItem) ||
    !(
      value.bankDistribution === null ||
      (Array.isArray(value.bankDistribution) &&
        value.bankDistribution.every(isPayslipBankLine))
    )
  ) {
    return false;
  }

  return true;
}

function isPayslipDocumentMeta(value: unknown): value is PayslipDocumentMeta {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.organizationName === "string" &&
    (value.jobTitle === null || typeof value.jobTitle === "string") &&
    (value.departmentName === null || typeof value.departmentName === "string")
  );
}

/** Fields frozen on a posted slip. Display-only header facts are not stored. */
function frozenPayslipDocumentMeta(
  meta: PayslipDocumentMeta,
): PayslipDocumentMeta {
  return {
    organizationName: meta.organizationName,
    jobTitle: meta.jobTitle,
    departmentName: meta.departmentName,
    ...(meta.watermarkSrc !== undefined
      ? { watermarkSrc: meta.watermarkSrc }
      : {}),
  };
}

export function buildPayslipSnapshot(
  payslip: PayslipPreview,
  meta: PayslipDocumentMeta,
  statutory?: PayslipStatutorySnapshot | null,
): PayslipSnapshotPayload {
  const redactedPayslip = redactPayslipPreview(payslip);
  const frozenMeta = frozenPayslipDocumentMeta(meta);

  if (statutory) {
    return {
      version: 2,
      payslip: redactedPayslip,
      meta: frozenMeta,
      statutory,
    };
  }

  return {
    version: 1,
    payslip: redactedPayslip,
    meta: frozenMeta,
  };
}

export function extractPayslipSnapshotTotals(
  payslip: PayslipPreview,
  meta: PayslipDocumentMeta,
): PayslipSnapshotTotals {
  return {
    currency: payslip.currency,
    grossPay: payslip.grossPay,
    totalDeductions: payslip.totalDeductions,
    netPay: payslip.netPay,
    baseSalary: payslip.baseSalary,
    allowancesTotal: payslip.allowancesTotal,
    monthlyTaxableEarnings: payslip.monthlyTaxableEarnings,
    employeeNumber: payslip.employee.employeeNumber,
    employeeName: payslip.employee.displayName,
    nisNumber: payslip.employee.nisNumber,
    birNumber: payslip.employee.birNumber,
    jobTitle: meta.jobTitle,
    departmentName: meta.departmentName,
    payFrequency: payslip.period.payFrequency,
    paymentMethod: payslip.period.paymentMethod,
  };
}

export function parsePayslipSnapshot(
  raw: unknown,
): PayslipSnapshotPayload | null {
  if (!isRecord(raw)) {
    return null;
  }

  const version = raw.version;
  if (version !== 1 && version !== 2) {
    return null;
  }

  if (!isPayslipPreview(raw.payslip) || !isPayslipDocumentMeta(raw.meta)) {
    return null;
  }

  if (version === 2) {
    return {
      version: 2,
      payslip: redactPayslipPreview(raw.payslip),
      meta: raw.meta,
      statutory: isRecord(raw.statutory)
        ? (raw.statutory as PayslipStatutorySnapshot)
        : undefined,
    };
  }

  return {
    version: 1,
    payslip: redactPayslipPreview(raw.payslip),
    meta: raw.meta,
  };
}

export function sumPayRunTotals(
  rows: Array<{
    grossPay: number;
    totalDeductions: number;
    netPay: number;
  }>,
): {
  employeeCount: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
} {
  return {
    employeeCount: rows.length,
    totalGross: sumMoney(...rows.map((row) => row.grossPay)),
    totalDeductions: sumMoney(...rows.map((row) => row.totalDeductions)),
    totalNet: sumMoney(...rows.map((row) => row.netPay)),
  };
}

/**
 * Post-invariant: denormalized payslip columns must match the frozen snapshot
 * JSON. Draft writers (`toPayslipCreateData` / `toPayslipRecalcUpdateData`) are
 * the only paths that dual-write; `postPayRunInTransaction` must not recompute.
 */
export function assertPayslipColumnsMatchSnapshot(input: {
  snapshot: unknown;
  columns: {
    grossPay: number;
    totalDeductions: number;
    netPay: number;
    baseSalary: number;
    allowancesTotal: number;
    monthlyTaxableEarnings: number;
  };
}): boolean {
  const parsed = parsePayslipSnapshot(input.snapshot);
  if (!parsed) {
    return false;
  }

  const { payslip } = parsed;
  return (
    payslip.grossPay === input.columns.grossPay &&
    payslip.totalDeductions === input.columns.totalDeductions &&
    payslip.netPay === input.columns.netPay &&
    payslip.baseSalary === input.columns.baseSalary &&
    payslip.allowancesTotal === input.columns.allowancesTotal &&
    payslip.monthlyTaxableEarnings === input.columns.monthlyTaxableEarnings
  );
}

