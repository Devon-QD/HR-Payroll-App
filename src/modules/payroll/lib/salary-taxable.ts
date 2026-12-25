import { moneyDiffCents } from "@/src/modules/payroll/lib/money";
import type { PayrollSalaryRow } from "@/src/modules/payroll/lib/payroll-salaries-types";

/** Taxable pay when it isn't the same as gross (a tax-free allowance, say); null when there is nothing to add. */
export function taxableIfDifferent(row: Pick<PayrollSalaryRow, "grossPay" | "monthlyTaxableEarnings">): number | null {
  if (row.grossPay == null || row.monthlyTaxableEarnings == null) return null;
  return moneyDiffCents(row.grossPay, row.monthlyTaxableEarnings) === 0 ? null : row.monthlyTaxableEarnings;
}
