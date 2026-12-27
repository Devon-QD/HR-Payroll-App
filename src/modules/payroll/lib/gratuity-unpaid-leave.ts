import { roundMoney } from "@/src/modules/payroll/lib/calculate-gratuity";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

type MarkedLine = { label: string; amount: number; code?: string | null; nisBenefit?: unknown; leaveCut?: { countsForGratuity?: boolean } };

/**
 * Unpaid leave and leave at reduced pay on a posted payslip: a minus earning
 * line (before tax) or a deduction (after tax, and payslips before v0.165.0).
 * The NIS benefit taken off is not unpaid leave, and a leave type can say
 * that its days count in full.
 */
export function unpaidLeaveOn(snapshot: unknown): number {
  const payslip = parsePayslipSnapshot(snapshot)?.payslip;
  if (!payslip) return 0;
  const isLeave = (line: MarkedLine) =>
    !line.nisBenefit && !line.leaveCut?.countsForGratuity && !/^NIS benefit for /i.test(line.label) &&
    (line.code === "UNPAID_LEAVE" || /^unpaid leave\b| at reduced pay$/i.test(line.label));
  const minusEarnings = (payslip.earnings as MarkedLine[]).filter((line) => isLeave(line) && line.amount < 0).reduce((sum, line) => sum - line.amount, 0);
  const deductions = (payslip.deductions as MarkedLine[]).filter((line) => isLeave(line) && line.amount > 0).reduce((sum, line) => sum + line.amount, 0);
  return roundMoney(minusEarnings + deductions);
}
