/**
 * Unused leave paid out when a contract ends (Pay engine). A leave type
 * marked "Pay out unused leave when the contract ends" is paid on the last
 * payslip of a contract, for leave that would otherwise be lost: when the
 * person leaves, or when leave years follow the contract.
 * Client-safe: pure.
 */

import { roundToCents } from "@/src/modules/payroll/lib/money";
import { salariedHourlyRate, type PayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";

/** Leave ledger reference for a payout; its id is the leave balance's id. */
export const LEAVE_PAYOUT_REFERENCE_TYPE = "PAYSLIP_LEAVE_PAYOUT";
/** A payout whose pay run was deleted, and the entry that put the days back. */
export const LEAVE_PAYOUT_UNDONE_REFERENCE_TYPE = "PAYSLIP_LEAVE_PAYOUT_UNDONE";

export const LEAVE_PAYOUT_LABEL = "Unused leave paid out";

/** What a payout line carries, so posting can take the days off the balance. */
export type LeavePayoutMark = { balanceId: string; quantity: number; unit: "DAYS" | "HOURS" };

export type PayoutBalance = {
  /** "YYYY-MM-DD" */
  cycleStart: string;
  cycleEnd: string;
  entitlement: number;
  /** Balance left now (the cycle close may already have set it to 0). */
  available: number;
  /** What the cycle close took as lost, when it has run (added back: it is paid instead). */
  closeExpired: number;
  /**
   * Days (or hours) already paid out for this balance by a posted payslip,
   * or null. Working the payslip out again shows the same payout, so a
   * correction never takes it back, and posting never takes it twice.
   */
  paidQuantity: number | null;
};

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Days (or hours) to pay for one balance when the contract's last day is
 * `lastDay`. Leave given for the whole year counts only up to the last day:
 * the part of the entitlement for the days after it is not paid.
 */
export function leavePayoutQuantity(balance: PayoutBalance, lastDay: string): { quantity: number; unearned: number } {
  if (balance.paidQuantity != null) return { quantity: round2(balance.paidQuantity), unearned: 0 };
  const unused = Math.max(0, balance.available) + Math.max(0, balance.closeExpired);
  const cycleDays = dayNumber(balance.cycleEnd) - dayNumber(balance.cycleStart) + 1;
  const after = Math.max(0, dayNumber(balance.cycleEnd) - dayNumber(lastDay));
  const unearned = cycleDays > 0 && after > 0 ? round2((Math.max(0, balance.entitlement) * after) / cycleDays) : 0;
  return { quantity: round2(Math.max(0, unused - unearned)), unearned };
}

/** Hours in a working day for a contract: its daily hours, else a fifth of its week, else 8. */
export function contractDayHours(input: { hoursPerDay: number | null; hoursPerWeek: number | null }): number {
  if (input.hoursPerDay != null && input.hoursPerDay > 0) return input.hoursPerDay;
  if (input.hoursPerWeek != null && input.hoursPerWeek > 0) return input.hoursPerWeek / 5;
  return 8;
}

/**
 * The hourly rate a payout uses. Monthly salaries use the Pay rules' hourly
 * rate; daily rates are spread over the day's hours; hourly rates are as is.
 */
export function leavePayoutHourlyRate(input: {
  payBasis: "SALARIED" | "DAILY" | "HOURLY";
  /** Monthly salary, day rate or hourly rate, by the pay basis. */
  rate: number;
  hoursPerDay: number;
  hoursPerWeek: number | null;
  rules: Pick<PayRulesVersion, "salariedHourly" | "monthlyHours">;
  /** Any day in the month paid ("YYYY-MM-DD"). */
  month: string;
}): number {
  switch (input.payBasis) {
    case "DAILY":
      return input.hoursPerDay > 0 ? input.rate / input.hoursPerDay : 0;
    case "HOURLY":
      return input.rate;
    default:
      return salariedHourlyRate({
        monthly: input.rate,
        hoursPerWeek: input.hoursPerWeek ?? input.hoursPerDay * 5,
        rules: input.rules,
        month: input.month,
      });
  }
}

/** Amount and the line's detail for one payout. */
export function leavePayoutAmount(input: {
  leaveTypeName: string;
  quantity: number;
  unit: "DAYS" | "HOURS";
  hourlyRate: number;
  hoursPerDay: number;
}): { amount: number; detail: string } {
  const perUnit = input.unit === "HOURS" ? input.hourlyRate : input.hourlyRate * input.hoursPerDay;
  const amount = roundToCents(input.quantity * perUnit);
  const unitWord = input.unit === "HOURS" ? (input.quantity === 1 ? "hour" : "hours") : input.quantity === 1 ? "day" : "days";
  const perWord = input.unit === "HOURS" ? "an hour" : "a day";
  return { amount, detail: `${input.leaveTypeName}: ${input.quantity} ${unitWord} × ${perUnit.toFixed(2)} ${perWord}` };
}
