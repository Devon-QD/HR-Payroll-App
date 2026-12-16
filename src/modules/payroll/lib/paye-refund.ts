/**
 * PAYE refunds in payroll (Pay rules → "PAYE taken too much"). When the
 * year's PAYE already taken is more than is due, and the pay rules say to
 * refund in payroll, the payslip gives it back as a minus PAYE line.
 * Client-safe: pure.
 */

import { roundToCents } from "@/src/modules/payroll/lib/money";

type CumulativeShape = { method: "CUMULATIVE"; taxToDate: number; payePaidYtdBefore: number };
type TaxYearShape = {
  method: "TAX_YEAR_PROJECTION";
  remainingTaxLiability: number;
  remainingPeriodsIncludingThis: number;
};

/**
 * The refund for this period, 0 when nothing was taken too much.
 * - Cumulative: everything taken beyond tax to date, given back now.
 * - Tax-year estimate: what was taken beyond the year's estimated tax,
 *   spread evenly over the periods left (this one included), because the
 *   estimate can still change.
 */
export function payeRefundThisPeriod(paye: CumulativeShape | TaxYearShape): number {
  if (paye.method === "CUMULATIVE") {
    return roundToCents(Math.max(0, paye.payePaidYtdBefore - paye.taxToDate));
  }
  const over = Math.max(0, -paye.remainingTaxLiability);
  const periods = Math.max(1, paye.remainingPeriodsIncludingThis);
  return roundToCents(over / periods);
}
