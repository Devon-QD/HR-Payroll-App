/**
 * Pay engine: every payslip line carries a code that says what it IS.
 * The label stays as display text only, so renaming a pay item can't
 * break the accounting journal, the TD4 or the statutory totals.
 *
 * Payslips saved before codes existed have labels only. `earningCode` and
 * `deductionCode` work those out once, here, from the label rules every
 * reader used to repeat. Nothing is rewritten in stored payslips.
 *
 * Client-safe: pure, no Prisma.
 */

export const EARNING_CODES = [
  "BASE_SALARY",
  "ALLOWANCE",
  "OVERTIME",
  "BONUS",
  "COMMISSION",
  "EXPENSE_REIMBURSEMENT",
  "GRATUITY",
  "CORRECTION_EARNING",
  "RECURRING_EARNING",
  "OTHER_EARNING",
  /** Unpaid leave or leave at reduced pay taken off before tax: a minus line. */
  "UNPAID_LEAVE",
] as const;
export type EarningCode = (typeof EARNING_CODES)[number];

export const DEDUCTION_CODES = [
  "PAYE",
  "NIS_EMPLOYEE",
  "HEALTH_SURCHARGE",
  "GRATUITY_TAX",
  "UNPAID_LEAVE",
  "RECURRING_DEDUCTION",
  "PAYMENT_ALLOCATION",
  "CORRECTION_DEDUCTION",
  "OTHER_DEDUCTION",
] as const;
export type DeductionCode = (typeof DEDUCTION_CODES)[number];

export const EMPLOYER_CODES = ["NIS_EMPLOYER", "NIS_CLASS_Z"] as const;
export type EmployerCode = (typeof EMPLOYER_CODES)[number];

export type PayLineCode = EarningCode | DeductionCode | EmployerCode;

/** Statutory deductions withheld from pay (PAYE, employee NIS, Health Surcharge). */
export const STATUTORY_DEDUCTION_CODES: ReadonlySet<DeductionCode> = new Set(["PAYE", "NIS_EMPLOYEE", "HEALTH_SURCHARGE"]);

/** Labels the calculator writes for statutory lines (display text). */
export const STATUTORY_LABELS = {
  PAYE: "PAYE (income tax)",
  NIS_EMPLOYEE: "NIS (employee)",
  HEALTH_SURCHARGE: "Health Surcharge",
  NIS_EMPLOYER: "NIS (employer)",
  NIS_CLASS_Z: "NIS Class Z (employer)",
} as const;

const EXPENSE_LABEL = /^expense reimbursement\b/i;
const BASE_SALARY_LABEL = /^(base salary|base|salary)\b/i;

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/** What an earning line is: its stored code, else worked out from an older label. */
export function earningCode(line: { label: string; code?: string | null }): EarningCode {
  if (isOneOf(EARNING_CODES, line.code)) return line.code;
  const label = line.label.trim();
  if (EXPENSE_LABEL.test(label)) return "EXPENSE_REIMBURSEMENT";
  if (BASE_SALARY_LABEL.test(label) && !/adjust|arrear|bonus/i.test(label)) return "BASE_SALARY";
  return "OTHER_EARNING";
}

/** What a deduction line is: its stored code, else worked out from an older label. */
export function deductionCode(line: { label: string; code?: string | null }): DeductionCode {
  if (isOneOf(DEDUCTION_CODES, line.code)) return line.code;
  const label = line.label.trim().toLowerCase();
  if (label === "paye" || label === "paye (income tax)") return "PAYE";
  if (label === "nis (employee)") return "NIS_EMPLOYEE";
  if (label === "health surcharge") return "HEALTH_SURCHARGE";
  if (label.startsWith("unpaid leave")) return "UNPAID_LEAVE";
  if (label.startsWith("bank transfer — ") || label.startsWith("manual payment — ")) return "PAYMENT_ALLOCATION";
  return "OTHER_DEDUCTION";
}

/** A draft pay-run line (PayrollLineItem.code) as a payslip line code. */
export function lineItemPayCode(
  item: { lineType: string; code: string; label?: string; notes?: string | null },
  expenseNotesPrefix = "expense-claim:",
): EarningCode | DeductionCode {
  if (item.lineType === "DEDUCTION") {
    if (item.code === "GRATUITY_TAX") return "GRATUITY_TAX";
    if (item.code === "CORRECTION_DEDUCTION") return "CORRECTION_DEDUCTION";
    if (item.code === "UNPAID_LEAVE") return "UNPAID_LEAVE";
    return "OTHER_DEDUCTION";
  }
  if (item.code === "OTHER_EARNING" && (item.notes?.startsWith(expenseNotesPrefix) || EXPENSE_LABEL.test(item.label?.trim() ?? ""))) {
    return "EXPENSE_REIMBURSEMENT";
  }
  if (isOneOf(EARNING_CODES, item.code)) return item.code;
  return "OTHER_EARNING";
}
