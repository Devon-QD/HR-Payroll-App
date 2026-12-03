/**
 * Pre-approve change / exception digest.
 *
 * Aggregates signals already on the pay run (variance flags, variable line
 * items, snapshot leave/overrides, readiness soft warnings, prior-employment
 * notes) into a compact “what changed” story — no new domain writes.
 */

import { roundToCents } from "@/src/modules/payroll/lib/money";
import type { PayVarianceFlag } from "@/src/modules/payroll/lib/pay-variance";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import {
  describeStatutoryChanges,
  type StatutoryAmounts,
} from "@/src/modules/payroll/lib/statutory-change";

export type PayRunChangeDigestCategoryKey =
  | "leave"
  | "overtime"
  | "bonus"
  | "overrides"
  | "statutory"
  | "readiness"
  | "prior_employment"
  | "other";

export type PayRunChangeDigestExample = {
  employeeId: string;
  employeeName: string;
  detail: string;
};

export type PayRunChangeDigestCategory = {
  key: PayRunChangeDigestCategoryKey;
  label: string;
  employeeCount: number;
  examples: PayRunChangeDigestExample[];
};

export type PayRunChangeDigest = {
  /** Material net-pay variance flags (same set as Exceptions panel). */
  netVarianceCount: number;
  /** Sum of deltaNet across flagged employees. */
  netVarianceTotalDelta: number;
  /** New-to-payroll flags (no prior posted net). */
  newPayeeCount: number;
  categories: PayRunChangeDigestCategory[];
  softWarningEmployeeCount: number;
  excludedCount: number;
};

export type PayRunChangeDigestSlipInput = {
  employeeId: string;
  employeeName: string;
  isExcluded: boolean;
  payrollWarnings: string[];
  lineItems: Array<{
    code: string;
    label: string;
    amount: string | number;
    notes?: string | null;
  }>;
  /** Raw payslip snapshot JSON when available. */
  snapshot?: unknown;
  /** PAYE / NIS / Health Surcharge now and in the last posted period (null: none). */
  statutory?: { current: StatutoryAmounts; prior: StatutoryAmounts | null };
};

const CATEGORY_LABEL: Record<PayRunChangeDigestCategoryKey, string> = {
  leave: "Unpaid leave",
  overtime: "Overtime",
  bonus: "Bonus / commission",
  overrides: "Statutory overrides",
  statutory: "PAYE, NIS or Health Surcharge started, stopped or changed",
  readiness: "Readiness soft warnings",
  prior_employment: "Prior employment",
  other: "Other adjustments",
};

const VARIABLE_CODE_CATEGORY: Record<string, PayRunChangeDigestCategoryKey> = {
  OVERTIME: "overtime",
  BONUS: "bonus",
  COMMISSION: "bonus",
  OTHER_EARNING: "other",
  OTHER_DEDUCTION: "other",
  CORRECTION_EARNING: "other",
  CORRECTION_DEDUCTION: "other",
};

const PRIOR_EMPLOYMENT_PATTERN =
  /prior[- ]employer|prior employment|previous employment/i;

const OVERRIDE_DETAIL_PATTERN = /^override\b|overridden/i;

function moneyFromLabel(value: string | number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  const cleaned = value.replace(/[^0-9.-]/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pushExample(
  bucket: Map<
    PayRunChangeDigestCategoryKey,
    { employees: Set<string>; examples: PayRunChangeDigestExample[] }
  >,
  key: PayRunChangeDigestCategoryKey,
  example: PayRunChangeDigestExample,
) {
  const entry = bucket.get(key) ?? {
    employees: new Set<string>(),
    examples: [],
  };
  entry.employees.add(example.employeeId);
  if (
    entry.examples.length < 4 &&
    !entry.examples.some(
      (row) =>
        row.employeeId === example.employeeId && row.detail === example.detail,
    )
  ) {
    entry.examples.push(example);
  }
  bucket.set(key, entry);
}

function isPriorEmploymentWarning(text: string): boolean {
  return PRIOR_EMPLOYMENT_PATTERN.test(text);
}

/**
 * Build a change digest for draft/approved review. Safe to call with empty
 * snapshots — variable lines and variance flags still contribute.
 */
export function buildPayRunChangeDigest(input: {
  varianceFlags: PayVarianceFlag[];
  excludedCount: number;
  slips: PayRunChangeDigestSlipInput[];
}): PayRunChangeDigest {
  const buckets = new Map<
    PayRunChangeDigestCategoryKey,
    { employees: Set<string>; examples: PayRunChangeDigestExample[] }
  >();

  let softWarningEmployeeCount = 0;

  for (const slip of input.slips) {
    if (slip.isExcluded) {
      continue;
    }

    for (const line of slip.lineItems) {
      const code = line.code.toUpperCase();
      const category = VARIABLE_CODE_CATEGORY[code];
      if (!category) {
        continue;
      }
      const amount = moneyFromLabel(line.amount);
      if (amount === 0) {
        continue;
      }
      pushExample(buckets, category, {
        employeeId: slip.employeeId,
        employeeName: slip.employeeName,
        detail: `${line.label} · ${typeof line.amount === "string" ? line.amount : amount.toFixed(2)}`,
      });
    }

    if (slip.statutory) {
      for (const detail of describeStatutoryChanges(slip.statutory.prior, slip.statutory.current)) {
        pushExample(buckets, "statutory", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail,
        });
      }
    }

    const warnings = slip.payrollWarnings ?? [];
    if (warnings.length > 0) {
      softWarningEmployeeCount += 1;
    }
    for (const warning of warnings) {
      if (isPriorEmploymentWarning(warning)) {
        pushExample(buckets, "prior_employment", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail: warning,
        });
      } else {
        pushExample(buckets, "readiness", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail: warning,
        });
      }
    }

    const parsed = parsePayslipSnapshot(slip.snapshot);
    if (!parsed) {
      continue;
    }

    for (const deduction of parsed.payslip.deductions) {
      if (/^unpaid leave\b/i.test(deduction.label)) {
        pushExample(buckets, "leave", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail: `${deduction.label} · ${deduction.amount.toFixed(2)}`,
        });
      }
      if (
        deduction.detail &&
        OVERRIDE_DETAIL_PATTERN.test(deduction.detail.trim())
      ) {
        pushExample(buckets, "overrides", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail: `${deduction.label} · ${deduction.detail}`,
        });
      }
    }

    for (const earning of parsed.payslip.earnings) {
      if (
        earning.detail &&
        OVERRIDE_DETAIL_PATTERN.test(earning.detail.trim())
      ) {
        pushExample(buckets, "overrides", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail: `${earning.label} · ${earning.detail}`,
        });
      }
    }

    for (const note of [
      ...(parsed.payslip.warnings ?? []),
      ...(parsed.payslip.notes ?? []),
    ]) {
      if (isPriorEmploymentWarning(note)) {
        pushExample(buckets, "prior_employment", {
          employeeId: slip.employeeId,
          employeeName: slip.employeeName,
          detail: note,
        });
      }
    }

    const prior = parsed.statutory?.priorEmployment;
    if (prior && prior.recordCount > 0) {
      pushExample(buckets, "prior_employment", {
        employeeId: slip.employeeId,
        employeeName: slip.employeeName,
        detail: prior.allVerified
          ? `Prior-employer YTD applied (${prior.recordCount} record${prior.recordCount === 1 ? "" : "s"})`
          : `Unverified prior-employer YTD (${prior.recordCount} record${prior.recordCount === 1 ? "" : "s"})`,
      });
    }
  }

  const categoryOrder: PayRunChangeDigestCategoryKey[] = [
    "leave",
    "overtime",
    "bonus",
    "overrides",
    "statutory",
    "prior_employment",
    "readiness",
    "other",
  ];

  const categories: PayRunChangeDigestCategory[] = [];
  for (const key of categoryOrder) {
    const entry = buckets.get(key);
    if (!entry || entry.employees.size === 0) {
      continue;
    }
    categories.push({
      key,
      label: CATEGORY_LABEL[key],
      employeeCount: entry.employees.size,
      examples: entry.examples,
    });
  }

  const flagged = input.varianceFlags.filter((flag) => flag.requiresExplanation);
  const netVarianceTotalDelta = roundToCents(
    flagged.reduce((sum, flag) => sum + flag.deltaNet, 0),
  );

  return {
    netVarianceCount: flagged.length,
    netVarianceTotalDelta,
    newPayeeCount: flagged.filter((flag) => flag.reason === "NEW").length,
    categories,
    softWarningEmployeeCount,
    excludedCount: input.excludedCount,
  };
}

export function payRunChangeDigestHasSignal(
  digest: PayRunChangeDigest,
): boolean {
  return (
    digest.netVarianceCount > 0 ||
    digest.categories.length > 0 ||
    digest.excludedCount > 0
  );
}
