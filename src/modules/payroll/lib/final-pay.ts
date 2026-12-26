/**
 * Final pay for a leaver: the choices, the steps and how a change after
 * approval is noticed. The amounts come from the payslip calculation, so the
 * page, the pay run and the statement can never disagree. Client-safe: pure.
 */
import { deductionCode, earningCode, STATUTORY_LABELS } from "@/src/modules/payroll/lib/pay-line-codes";
import { describeFigureChanges, payslipFigures, sameFigures } from "@/src/modules/payroll/lib/payslip-figures";
import type { FinalPayLoanChoice } from "@/src/modules/payroll/lib/recurring-payroll-items";

export type { FinalPayLoanChoice };
export type FinalPayStatus = "DRAFT" | "SENT" | "APPROVED" | "PAID";

export type LoanChoice = {
  itemId: string;
  choice: FinalPayLoanChoice;
  /** What was agreed with the person. Needed to take all of it. */
  agreement: string | null;
};

export type ExtraLine = {
  id: string;
  kind: "EARNING" | "DEDUCTION";
  label: string;
  amount: number;
  isTaxable: boolean;
};

export type FigureLine = { label: string; amount: number; detail?: string; code?: string };

/** What was sent for approval. */
export type FinalPayFigures = {
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  earnings: FigureLine[];
  deductions: FigureLine[];
};

const LOAN_CHOICES: readonly FinalPayLoanChoice[] = ["ALL", "USUAL", "NONE"];

export const LOAN_CHOICE_LABEL: Record<FinalPayLoanChoice, string> = {
  ALL: "Take all of it",
  USUAL: "Take the usual amount",
  NONE: "Take nothing",
};

export function parseLoanChoice(value: unknown): FinalPayLoanChoice | null {
  return LOAN_CHOICES.find((choice) => choice === value) ?? null;
}

export function parseLoanChoices(value: unknown): LoanChoice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    const choice = parseLoanChoice(row?.choice);
    if (!choice || typeof row?.itemId !== "string") return [];
    return [{ itemId: row.itemId, choice, agreement: typeof row.agreement === "string" && row.agreement.trim() ? row.agreement.trim() : null }];
  });
}

export function parseExtraLines(value: unknown): ExtraLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) =>
    typeof row?.id === "string" && typeof row?.label === "string" && typeof row?.amount === "number" && row.amount > 0 && (row.kind === "EARNING" || row.kind === "DEDUCTION")
      ? [{ id: row.id, kind: row.kind, label: row.label, amount: row.amount, isTaxable: row.kind === "EARNING" && row.isTaxable !== false }]
      : [],
  );
}

export function parseFinalPayFigures(value: unknown): FinalPayFigures | null {
  const row = value as FinalPayFigures | null;
  return row && typeof row === "object" && typeof row.netPay === "number" && Array.isArray(row.earnings) && Array.isArray(row.deductions) ? row : null;
}

/** Keeps only what is compared and shown later. */
export function toFinalPayFigures(slip: FinalPayFigures): FinalPayFigures {
  const line = ({ label, amount, detail, code }: FigureLine): FigureLine => ({ label, amount, ...(detail ? { detail } : {}), ...(code ? { code } : {}) });
  return {
    grossPay: slip.grossPay,
    totalDeductions: slip.totalDeductions,
    netPay: slip.netPay,
    earnings: slip.earnings.map(line),
    deductions: slip.deductions.map(line),
  };
}

/** What changed since it was sent, in plain words, or null. Employer costs are not part of final pay. */
export function finalPayChange(sent: FinalPayFigures | null, now: FinalPayFigures): string | null {
  if (!sent) return null;
  const before = payslipFigures({ ...sent, employerContributions: [] });
  const after = payslipFigures({ ...now, employerContributions: [] });
  if (sameFigures(before, after)) return null;
  return describeFigureChanges("", before, after)!.replace(/^: /, "");
}

/** Loans on a leaver's record that somebody has to choose about. A court order always takes its usual amount. */
export function needsLoanChoice(item: { kind: string; category: string; remainingBalance: number | null }): boolean {
  return item.kind === "DEDUCTION" && item.category !== "GARNISHMENT" && item.remainingBalance != null && item.remainingBalance > 0;
}

/** What is still to decide, by name. */
export function leftToDecide(input: {
  gratuity: { early: boolean; choice: string | null } | null;
  loans: ReadonlyArray<{ name: string; choice: FinalPayLoanChoice | null; agreement: string | null }>;
}): string[] {
  const left: string[] = [];
  if (input.gratuity?.early && !input.gratuity.choice) left.push("gratuity");
  for (const loan of input.loans) if (!loan.choice || (loan.choice === "ALL" && !loan.agreement)) left.push(loan.name.toLowerCase());
  return left;
}

/** "a", "a and b", "a, b and c". */
export function listWords(words: readonly string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

export type FinalPayStep = { title: string; detail: string; state: "done" | "now" | "next" };

/** The four steps across the top. */
export function finalPaySteps(input: { status: FinalPayStatus; left: readonly string[]; month: string; finished: boolean }): FinalPayStep[] {
  const now = input.finished ? 5 : { DRAFT: 1, SENT: 2, APPROVED: 3, PAID: 4 }[input.status];
  const decided = input.left.length === 0;
  return [
    { title: "Decide", detail: decided ? "All decided" : sentence(listWords(input.left)) },
    { title: "Second person approves", detail: "Not the person who sent it" },
    { title: "Paid", detail: `With the ${input.month} pay run` },
    { title: "Finished", detail: "The leaving task closes itself" },
  ].map((step, index) => ({ ...step, state: index + 1 < now ? "done" : index + 1 === now ? "now" : "next" }));
}

export function sentence(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}

export function finalPayStateLabel(input: { status: FinalPayStatus; left: number; changed: boolean }): string {
  if (input.status === "PAID") return "Paid";
  if (input.status === "APPROVED") return input.changed ? "Changed since approval" : "Approved";
  if (input.status === "SENT") return "Waiting for approval";
  return input.left > 0 ? "To decide" : "Ready to send";
}

/** A deduction line that belongs to a loan, matched by the item's name. */
export function loanLineAmount(deductions: readonly FigureLine[], name: string): number {
  return deductions.filter((line) => line.label === name && deductionCode(line as never) === "RECURRING_DEDUCTION").reduce((sum, line) => sum + line.amount, 0);
}

/** A line added on the final pay page carries the note "Final pay"; say what that means. */
const lineDetail = (detail: string | null | undefined) => (detail?.endsWith("· Final pay") ? "Added by payroll" : (detail ?? null));

export type FinalPayRow = { key: string; name: string; how: string | null; /** Null while it is not chosen yet. */ amount: number | null };

export const plainMoney = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "15 Jan". */
export function shortDay(iso: string): string {
  return new Date(`${iso}T00:00:00.000Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** The two tables, in plain words. The amounts are the payslip's own. */
export function finalPayRows(input: {
  figures: FinalPayFigures;
  /** First and last day this payslip pays for. */
  days: { from: string; to: string } | null;
  gratuity: { how: string | null; choice: "TIME_WORKED" | "NONE" | null; undecided: boolean } | null;
  loans: ReadonlyArray<{ itemId: string; name: string; owed: number; choice: FinalPayLoanChoice | null }>;
}): { pay: FinalPayRow[]; off: FinalPayRow[] } {
  const { figures, gratuity } = input;
  const pay = figures.earnings.map((line, index): FinalPayRow => {
    const code = earningCode(line);
    const name =
      code === "BASE_SALARY" && input.days ? `Salary, ${shortDay(input.days.from)} to ${shortDay(input.days.to)}` : code === "GRATUITY" ? "Gratuity" : line.label;
    return { key: `pay-${index}`, name, how: code === "GRATUITY" ? (gratuity?.how ?? null) : lineDetail(line.detail), amount: line.amount };
  });
  const hasGratuity = figures.earnings.some((line) => earningCode(line) === "GRATUITY");
  if (gratuity && !hasGratuity && (gratuity.undecided || gratuity.choice === "NONE")) {
    pay.push({ key: "gratuity", name: "Gratuity", how: gratuity.undecided ? "Not chosen yet" : "None chosen", amount: gratuity.undecided ? null : 0 });
  }

  const seen = new Set<string>();
  const off = figures.deductions.map((line, index): FinalPayRow => {
    const code = deductionCode(line);
    const loan = code === "RECURRING_DEDUCTION" ? input.loans.find((row) => row.name === line.label) : undefined;
    if (loan) seen.add(loan.itemId);
    if (code === "GRATUITY_TAX") {
      const gross = figures.earnings.filter((row) => earningCode(row) === "GRATUITY").reduce((sum, row) => sum + row.amount, 0);
      return { key: `off-${index}`, name: "Tax on gratuity", how: gross > 0 ? `${Math.round((line.amount / gross) * 1000) / 10}% of the gratuity` : null, amount: line.amount };
    }
    return {
      key: `off-${index}`,
      name: line.label === STATUTORY_LABELS.PAYE ? "PAYE" : line.label === STATUTORY_LABELS.NIS_EMPLOYEE ? "NIS" : line.label,
      how: loan ? (loan.choice === "ALL" ? "All that is owed" : "Usual monthly amount") : code === "RECURRING_DEDUCTION" ? null : lineDetail(line.detail),
      amount: line.amount,
    };
  });
  for (const loan of input.loans) {
    if (seen.has(loan.itemId)) continue;
    off.push({ key: loan.itemId, name: loan.name, how: loan.choice ? "Nothing taken" : "Not chosen yet", amount: loan.choice ? 0 : null });
  }
  return { pay, off };
}

/** What each loan choice means in money. */
export function loanChoiceDetail(choice: FinalPayLoanChoice, loan: { owed: number; usual: number }, firstName: string): string {
  const usual = Math.min(loan.usual, loan.owed);
  if (choice === "ALL") return `${plainMoney(loan.owed)}, if ${firstName} agreed`;
  if (choice === "USUAL") return loan.owed - usual > 0 ? `${plainMoney(usual)}. ${plainMoney(loan.owed - usual)} stays owed` : `${plainMoney(usual)}. Nothing stays owed`;
  return `${plainMoney(loan.owed)} stays owed`;
}
