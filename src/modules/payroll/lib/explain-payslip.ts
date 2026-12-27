/**
 * A payslip in plain words, for the person it belongs to: what each line is,
 * and what changed since the last one. It only reads the figures already on
 * the payslips and works out no pay. Pure, client-safe.
 */
import { GLOSSARY } from "@/src/lib/glossary";
import { roundToCents, sumMoney } from "@/src/modules/payroll/lib/money";
import { deductionCode, earningCode, type DeductionCode, type EarningCode } from "@/src/modules/payroll/lib/pay-line-codes";
import { payslipDeductionLabelForDisplay, payslipEarningLabelForDisplay, type PayslipLineItem } from "@/src/modules/payroll/lib/payslip-preview";

const EARNING_WORDS: Record<EarningCode, string> = {
  BASE_SALARY: "Your basic pay under your contract.",
  ALLOWANCE: "An allowance paid on top of basic pay, as your contract sets out.",
  OVERTIME: "Pay for approved overtime.",
  BONUS: "A one-off payment on top of your normal pay.",
  COMMISSION: "Commission you earned.",
  EXPENSE_REIMBURSEMENT: "Money you spent for work, paid back to you. It is not earnings, so it is not in gross pay.",
  GRATUITY: "Gratuity paid under your contract.",
  CORRECTION_EARNING: "Puts right an earlier pay.",
  RECURRING_EARNING: "An amount added to each pay.",
  OTHER_EARNING: "Added to this pay. Payroll can tell you what it is for.",
  UNPAID_LEAVE: "Leave that is unpaid or at reduced pay, taken off before tax.",
};

const DEDUCTION_WORDS: Record<DeductionCode, string> = {
  PAYE: GLOSSARY.PAYE.meaning,
  NIS_EMPLOYEE: GLOSSARY.NIS.meaning,
  HEALTH_SURCHARGE: GLOSSARY.HS.meaning,
  GRATUITY_TAX: "Income tax on your gratuity.",
  UNPAID_LEAVE: "Leave that is unpaid or at reduced pay.",
  RECURRING_DEDUCTION: "An amount taken from each pay, such as a loan or savings.",
  PAYMENT_ALLOCATION: "Part of your pay, sent to another account or place you chose.",
  CORRECTION_DEDUCTION: "Puts right an earlier pay.",
  OTHER_DEDUCTION: "Taken from this pay. Payroll can tell you what it is for.",
};

export type ExplainedLine = { label: string; amount: number; meaning: string };
type Lines = { earnings: PayslipLineItem[]; deductions: PayslipLineItem[] };
type Slip = Lines & { grossPay: number; totalDeductions: number; netPay: number };

/** Lines with the same name are one line here, with their total. */
function gather(lines: { label: string; amount: number; meaning: string }[]): ExplainedLine[] {
  const byLabel = new Map<string, ExplainedLine>();
  for (const line of lines) {
    const seen = byLabel.get(line.label);
    if (seen) seen.amount = sumMoney(seen.amount, line.amount);
    else byLabel.set(line.label, { ...line });
  }
  return [...byLabel.values()];
}

const earnings = (slip: Lines) => gather(slip.earnings.map((l) => ({ label: payslipEarningLabelForDisplay(l.label), amount: l.amount, meaning: EARNING_WORDS[earningCode(l)] })));
const deductions = (slip: Lines) => gather(slip.deductions.map((l) => ({ label: payslipDeductionLabelForDisplay(l.label), amount: l.amount, meaning: DEDUCTION_WORDS[deductionCode(l)] })));

export function explainPayslip(slip: Lines): { earnings: ExplainedLine[]; deductions: ExplainedLine[] } {
  return { earnings: earnings(slip), deductions: deductions(slip) };
}

export type PayslipChange = { label: string; side: "earning" | "deduction"; before: number | null; now: number | null; difference: number };
export type PayslipChanges = { netDifference: number; lines: PayslipChange[] };

/** What moved between two payslips, biggest first. Lines that stayed the same are left out. */
export function payslipChanges(now: Slip, before: Slip): PayslipChanges {
  const compare = (side: PayslipChange["side"], a: ExplainedLine[], b: ExplainedLine[]): PayslipChange[] =>
    [...new Set([...a, ...b].map((l) => l.label))].map((label) => {
      const current = a.find((l) => l.label === label)?.amount ?? null;
      const earlier = b.find((l) => l.label === label)?.amount ?? null;
      return { label, side, now: current, before: earlier, difference: roundToCents((current ?? 0) - (earlier ?? 0)) };
    });
  return {
    netDifference: roundToCents(now.netPay - before.netPay),
    lines: [...compare("earning", earnings(now), earnings(before)), ...compare("deduction", deductions(now), deductions(before))]
      .filter((l) => l.difference !== 0)
      .sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference)),
  };
}
