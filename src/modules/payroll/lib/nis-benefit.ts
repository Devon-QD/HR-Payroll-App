/**
 * NIS benefit offset (Pay engine): when a leave type takes the NIS benefit
 * off pay, the amount NIS paid for a leave comes off the next regular payslip
 * after the leave ends, once. Client-safe: pure.
 */

import { formatDisplayDate } from "@/src/lib/format";

/** "NIS benefit for Sick leave": short, so it fits a payslip column. */
export function nisBenefitLabel(leaveTypeName: string): string {
  return `NIS benefit for ${leaveTypeName}`;
}

/** The small print: the leave's dates and why it comes off. */
export function nisBenefitDetail(start: string, end: string): string {
  const span = start === end ? formatDisplayDate(start) : `${formatDisplayDate(start)} to ${formatDisplayDate(end)}`;
  return `Paid by NIS for the leave ${span}, so it comes off the pay for it`;
}

export const NIS_BENEFIT_MAX = 1_000_000;

/** Checks an amount from the form: more than 0, at most a million, to the cent. */
export function checkNisBenefitAmount(value: number | null): { ok: true; amount: number } | { ok: false; message: string } {
  if (value == null || !Number.isFinite(value) || value <= 0) return { ok: false, message: "Enter the amount NIS paid, more than 0." };
  if (value > NIS_BENEFIT_MAX) return { ok: false, message: "The amount must be at most 1,000,000." };
  return { ok: true, amount: Math.round(value * 100) / 100 };
}
