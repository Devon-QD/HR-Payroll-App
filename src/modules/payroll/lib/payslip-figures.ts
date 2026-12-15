/**
 * Pay engine step 3: a payslip's figures, as one comparable value.
 *
 * Two calculations of the same payslip are "the same" when every amount
 * that is paid, withheld or reported is the same: gross, each statutory
 * deduction, every other deduction and earning amount, employer cost and
 * net. Labels, codes and wording are left out, so renaming a pay item or
 * a release that adds codes never counts as a change.
 *
 * Client-safe: pure.
 */
import { deductionCode } from "@/src/modules/payroll/lib/pay-line-codes";
import { toCents } from "@/src/modules/payroll/lib/money";

type Line = { label: string; amount: number; code?: string | null };

export type PayslipFiguresInput = {
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  earnings: Line[];
  deductions: Line[];
  employerContributions?: Line[];
};

/** All in cents. */
export type PayslipFigures = {
  gross: number;
  deductions: number;
  net: number;
  paye: number;
  nis: number;
  healthSurcharge: number;
  employer: number;
  otherDeductions: number[];
  earnings: number[];
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export function payslipFigures(slip: PayslipFiguresInput): PayslipFigures {
  const byCode = (code: string) => sum(slip.deductions.filter((line) => deductionCode(line) === code).map((line) => toCents(line.amount)));
  return {
    gross: toCents(slip.grossPay),
    deductions: toCents(slip.totalDeductions),
    net: toCents(slip.netPay),
    paye: byCode("PAYE"),
    nis: byCode("NIS_EMPLOYEE"),
    healthSurcharge: byCode("HEALTH_SURCHARGE"),
    employer: sum((slip.employerContributions ?? []).map((line) => toCents(line.amount))),
    otherDeductions: slip.deductions
      .filter((line) => !["PAYE", "NIS_EMPLOYEE", "HEALTH_SURCHARGE"].includes(deductionCode(line)))
      .map((line) => toCents(line.amount))
      .sort((a, b) => a - b),
    earnings: slip.earnings.map((line) => toCents(line.amount)).sort((a, b) => a - b),
  };
}

/** A short, stable key: equal keys mean equal figures. */
export function figuresKey(figures: PayslipFigures): string {
  return JSON.stringify([
    figures.gross,
    figures.deductions,
    figures.net,
    figures.paye,
    figures.nis,
    figures.healthSurcharge,
    figures.employer,
    figures.otherDeductions,
    figures.earnings,
  ]);
}

export function sameFigures(a: PayslipFigures, b: PayslipFigures): boolean {
  return figuresKey(a) === figuresKey(b);
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * What changed for one person, in plain words, or null when nothing did.
 * e.g. "Jane Doe: gross 5,000.00 → 5,500.00, PAYE 600.00 → 700.00, net 4,000.00 → 4,300.00"
 */
export function describeFigureChanges(name: string, before: PayslipFigures, after: PayslipFigures): string | null {
  if (sameFigures(before, after)) return null;
  const parts: string[] = [];
  const add = (label: string, from: number, to: number) => {
    if (from !== to) parts.push(`${label} ${money(from)} → ${money(to)}`);
  };
  add("gross", before.gross, after.gross);
  add("PAYE", before.paye, after.paye);
  add("NIS", before.nis, after.nis);
  add("Health Surcharge", before.healthSurcharge, after.healthSurcharge);
  add("other deductions", sum(before.otherDeductions), sum(after.otherDeductions));
  add("net", before.net, after.net);
  if (parts.length === 0) parts.push("pay lines changed, same totals");
  return `${name}: ${parts.join(", ")}`;
}
