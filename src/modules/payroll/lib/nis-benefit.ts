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

/** "Maternity leave made up to full pay". */
export function nisTopUpLabel(leaveTypeName: string): string {
  return `${leaveTypeName} made up to full pay`;
}

/**
 * Made up to full pay: the employer pays what the leave's steps give, or full
 * pay less the NIS benefit when that is more. The steps already took
 * `notPaid` off, so only what NIS didn't cover of it is paid back.
 */
export function nisTopUpAmount(notPaid: number, benefit: number): number {
  return Math.max(0, Math.round((notPaid - benefit) * 100) / 100);
}

type CutLine = { label: string; amount: number; code?: string | null; leaveCut?: { leaveRequestId?: string } };

/**
 * What a payslip's steps took off for one leave: a minus earning (before tax)
 * or a deduction (after tax). Lines saved without the leave's id are matched
 * by the leave type's name; the caller only passes payslips of its months.
 */
export function takenOffForLeave(slip: { earnings?: readonly CutLine[]; deductions?: readonly CutLine[] } | null | undefined, leave: { id: string; leaveTypeName: string }): number {
  const isIts = (line: CutLine) => (line.leaveCut?.leaveRequestId ? line.leaveCut.leaveRequestId === leave.id : line.label === `${leave.leaveTypeName} at reduced pay`);
  const earnings = (slip?.earnings ?? []).filter((line) => line.amount < 0 && isIts(line)).reduce((sum, line) => sum - line.amount, 0);
  const deductions = (slip?.deductions ?? []).filter((line) => line.amount > 0 && isIts(line)).reduce((sum, line) => sum + line.amount, 0);
  return Math.round((earnings + deductions) * 100) / 100;
}

export const NIS_BENEFIT_MAX = 1_000_000;

/** Checks an amount from the form: more than 0, at most a million, to the cent. */
export function checkNisBenefitAmount(value: number | null): { ok: true; amount: number } | { ok: false; message: string } {
  if (value == null || !Number.isFinite(value) || value <= 0) return { ok: false, message: "Enter the amount NIS paid, more than 0." };
  if (value > NIS_BENEFIT_MAX) return { ok: false, message: "The amount must be at most 1,000,000." };
  return { ok: true, amount: Math.round(value * 100) / 100 };
}
