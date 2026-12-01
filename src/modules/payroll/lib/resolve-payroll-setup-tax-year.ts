import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";

/**
 * Resolve which tax year payroll setup loaders should query for tax profile,
 * prior-employment YTD, and opening YTD.
 *
 * Prefer an explicit period tax year (from periodEnd / statutory as-of of the
 * run). Defaults to today’s calendar tax year for admin “current setup” views.
 * Callers must not fall back across years when a period-year row is missing.
 */
export function resolvePayrollSetupTaxYear(taxYear?: number): number {
  if (taxYear != null && Number.isFinite(taxYear)) {
    return Math.trunc(taxYear);
  }
  return taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));
}
