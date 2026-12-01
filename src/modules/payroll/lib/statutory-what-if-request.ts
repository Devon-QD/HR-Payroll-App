/**
 * Parse / gate helpers for the statutory what-if request (shared by the server
 * action and the XLSX export route).
 */
import type { WhatIfPayeDraft } from "@/src/modules/payroll/lib/statutory-what-if";

/** Payroll view/setup roles may run the what-if (totals only for view). */
export const STATUTORY_WHAT_IF_CAPABILITIES = [
  "payroll.view",
  "payroll.setup",
  "payroll.manage",
] as const;

/**
 * Per-employee what-if amounts reveal pay. Shown only to roles with salary
 * visibility (payroll setup clerks and payroll officers); view-only roles see
 * totals. There is no dedicated salary-visibility permission in the catalogue
 * yet — extend this list if one is added.
 */
export const PAYROLL_SALARY_VISIBILITY_CAPABILITIES = [
  "payroll.setup",
  "payroll.manage",
] as const;

export type StatutoryWhatIfRequestInput = {
  payrollPeriodId: string;
  paye: WhatIfPayeDraft | null;
  nisVersionEffectiveFrom: string | null;
  healthConfigId: string | null;
};

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value.replaceAll(",", ""));
  return Number.NaN;
}

/** Tolerant parse of the JSON payload; invalid numbers stay NaN for validation. */
export function parseStatutoryWhatIfRequest(
  raw: unknown,
): StatutoryWhatIfRequestInput | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const payrollPeriodId =
    typeof record.payrollPeriodId === "string" ? record.payrollPeriodId.trim() : "";
  if (!payrollPeriodId) return null;

  let paye: WhatIfPayeDraft | null = null;
  if (record.paye && typeof record.paye === "object") {
    const draft = record.paye as Record<string, unknown>;
    paye = {
      personalAllowanceAnnual: toNumber(draft.personalAllowanceAnnual),
      nisDeductiblePortion: toNumber(draft.nisDeductiblePortion),
      approvedDeductionCapAnnual: toNumber(draft.approvedDeductionCapAnnual),
      brackets: Array.isArray(draft.brackets)
        ? draft.brackets.map((bracket) => {
            const row = (bracket ?? {}) as Record<string, unknown>;
            const upTo = row.upToAmount;
            return {
              upToAmount:
                upTo == null || (typeof upTo === "string" && upTo.trim() === "")
                  ? null
                  : toNumber(upTo),
              ratePercent: toNumber(row.ratePercent),
            };
          })
        : [],
    };
  }

  const nisVersion =
    typeof record.nisVersionEffectiveFrom === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(record.nisVersionEffectiveFrom)
      ? record.nisVersionEffectiveFrom
      : null;
  const healthConfigId =
    typeof record.healthConfigId === "string" && record.healthConfigId.trim() !== ""
      ? record.healthConfigId.trim()
      : null;

  return { payrollPeriodId, paye, nisVersionEffectiveFrom: nisVersion, healthConfigId };
}
