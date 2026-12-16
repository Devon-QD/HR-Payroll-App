/**
 * Limit on deductions (Pay rules): loans, recurring and one-off deductions
 * take at most a share of pay after PAYE, NIS and Health Surcharge, or leave
 * a take-home amount. They are taken in order until the room runs out.
 * Client-safe: pure.
 */

import { fromCents, toCents } from "@/src/modules/payroll/lib/money";
import type { PayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";

export type DeductionLimitRule = Pick<PayRulesVersion, "deductionLimit" | "deductionLimitPercent" | "deductionMinimumNet">;

/** Deduction codes the limit covers. PAYE, NIS, Health Surcharge, unpaid leave, gratuity tax and corrections are always taken. */
export const LIMITED_DEDUCTION_CODES: ReadonlySet<string> = new Set(["RECURRING_DEDUCTION", "OTHER_DEDUCTION"]);

/**
 * How much the limited deductions may take, from pay after every deduction
 * that is always taken. Null when there is no limit.
 */
export function deductionRoom(rule: DeductionLimitRule, payAfterAlwaysTaken: number): number | null {
  const base = Math.max(0, payAfterAlwaysTaken);
  if (rule.deductionLimit === "SHARE_OF_PAY") return fromCents(Math.floor((toCents(base) * rule.deductionLimitPercent) / 100));
  if (rule.deductionLimit === "MINIMUM_NET") return fromCents(Math.max(0, toCents(base) - toCents(rule.deductionMinimumNet)));
  return null;
}

/** Amounts taken, in order, within the room; the rest is not taken. */
export function takeWithinRoom(amounts: number[], room: number | null): number[] {
  if (room == null) return amounts.slice();
  let left = toCents(room);
  return amounts.map((amount) => {
    const wanted = Math.max(0, toCents(amount));
    const taken = Math.min(wanted, left);
    left -= taken;
    return fromCents(taken);
  });
}
