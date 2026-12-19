/**
 * Expense claims: pure rules (no Prisma). An employee claims a reimbursement
 * with a receipt; their approver (approval path) approves or returns it;
 * payroll adds approved claims to a draft pay run as a non-taxable earning,
 * so no PAYE, NIS or Health Surcharge is taken; posting the run pays it.
 */

import { STATUS_TONE, type StatusTone } from "@/src/lib/status-tone";

export const EXPENSE_STATUSES = [
  "SUBMITTED",
  "RETURNED",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "IN_PAY_RUN",
  "PAID",
  "DELETED",
] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = {
  SUBMITTED: "Waiting for approval",
  RETURNED: "Returned for changes",
  APPROVED: "Approved · waiting for payroll",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  IN_PAY_RUN: "In a pay run",
  PAID: "Paid",
  DELETED: "Deleted",
};

export type ExpenseTone = StatusTone;

/** Badge tone per status: shared words follow src/lib/status-tone.ts. */
export const EXPENSE_STATUS_TONE: Record<ExpenseStatus, ExpenseTone> = {
  SUBMITTED: STATUS_TONE.SUBMITTED,
  // Back with the employee to fix: needs their attention.
  RETURNED: "warning",
  APPROVED: STATUS_TONE.APPROVED,
  REJECTED: STATUS_TONE.REJECTED,
  CANCELLED: STATUS_TONE.CANCELLED,
  IN_PAY_RUN: "info",
  PAID: STATUS_TONE.PAID,
  DELETED: "neutral",
};

/** Label on the payslip line. */
export const EXPENSE_PAYSLIP_LABEL = "Expense reimbursement";
/** Notes prefix on the payroll line, so the claim and line can be matched. */
export const EXPENSE_LINE_NOTES_PREFIX = "expense-claim:";

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPT_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export function formatClaimNumber(sequence: number): string {
  return `EXP-${String(sequence).padStart(5, "0")}`;
}

/** Next number from the existing ones (EXP-00012 → 13). */
export function nextClaimSequence(existing: string[]): number {
  let max = 0;
  for (const value of existing) {
    const match = /^EXP-(\d+)$/.exec(value);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

export type CategoryRule = {
  name: string;
  limitAmount: number | null;
  /** 0 = always, null = never. */
  receiptRequiredAbove: number | null;
  isActive: boolean;
};

export function receiptRequired(category: Pick<CategoryRule, "receiptRequiredAbove">, amount: number): boolean {
  if (category.receiptRequiredAbove === null) return false;
  return amount > category.receiptRequiredAbove || category.receiptRequiredAbove === 0;
}

/** Problems with a claim before it is submitted; empty = fine. */
export function validateClaim(input: {
  amount: number;
  incurredOn: string;
  today: string;
  description: string;
  category: CategoryRule | null;
  hasReceipt: boolean;
}): string[] {
  const problems: string[] = [];
  if (!input.category || !input.category.isActive) problems.push("Choose a category.");
  if (!Number.isFinite(input.amount) || input.amount <= 0) problems.push("Enter an amount above zero.");
  else if (Math.round(input.amount * 100) !== input.amount * 100) problems.push("Use at most two decimal places.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.incurredOn)) problems.push("Enter the date you spent it.");
  else if (input.incurredOn > input.today) problems.push("The date can't be in the future.");
  if (input.description.trim().length < 3) problems.push("Say what it was for.");
  if (input.category && input.category.limitAmount !== null && input.amount > input.category.limitAmount) {
    problems.push(`${input.category.name} claims are limited to ${input.category.limitAmount.toFixed(2)}.`);
  }
  if (input.category && receiptRequired(input.category, input.amount) && !input.hasReceipt) {
    problems.push("Attach the receipt.");
  }
  return problems;
}

/** The employee may change or cancel a claim until it is decided. */
export function canEmployeeEdit(status: ExpenseStatus): boolean {
  return status === "SUBMITTED" || status === "RETURNED";
}

/** Approve, return or reject: only while waiting for approval. */
export function canDecide(status: ExpenseStatus): boolean {
  return status === "SUBMITTED";
}

/** Payroll may add approved claims to a draft pay run. */
export function canAddToPayRun(status: ExpenseStatus): boolean {
  return status === "APPROVED";
}

/**
 * Delete a claim made in error. Never once it is on a pay run or paid (take
 * it off the pay run first). The claimant may delete their own claim until
 * it is approved; HR and payroll may delete any other claim.
 */
export function canDeleteClaim(status: ExpenseStatus, viewer: { own: boolean; admin: boolean }): boolean {
  if (status === "IN_PAY_RUN" || status === "PAID" || status === "DELETED") return false;
  if (viewer.admin) return true;
  return viewer.own && status !== "APPROVED";
}
