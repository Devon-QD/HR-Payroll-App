/**
 * Which posted months a person is still owed for, worked out from the runs
 * themselves. Nothing here pays anybody: a month becomes a draft run that is
 * reviewed, approved and posted like any other.
 */
export type BackPayRun = { id: string; number: string; kind: "REGULAR" | "CORRECTION" | "OFF_CYCLE"; status: string; postedAt: Date | null };
export type BackPaySlip = { run: BackPayRun; status: "DRAFT" | "POSTED" | "EXCLUDED" | "VOID"; baseSalary: number; exclusionReason: string | null; contractEnded: boolean };

export type BackPayInput = {
  /** The posted regular run of their group. Months without one are not judged. */
  regularRun: BackPayRun;
  slips: readonly BackPaySlip[];
  /** When a salary covering part of the month was entered or changed late. */
  stepsEnteredAt: readonly Date[];
  /** Null when every covered day has a contract and a salary. */
  coverage: string | null;
  suspended: string | null;
  decided: boolean;
};

export type BackPayVerdict =
  | { state: "NOTHING" }
  /** Deliberate, unknown or beyond what can be worked out: said, never proposed. */
  | { state: "HELD"; reason: string }
  | { state: "IN_RUN" | "PAID" | "BY_HAND"; run: BackPayRun; reason: string | null }
  | { state: "DECIDED" }
  | { state: "OWED"; kind: "MISSED" | "SHORT"; runKind: "OFF_CYCLE" | "CORRECTION"; source: BackPayRun };

const OPEN_RUN = new Set(["DRAFT", "APPROVED"]);
const isOpen = (slip: BackPaySlip) => slip.status === "DRAFT" && OPEN_RUN.has(slip.run.status);

export function judgeMonth(input: BackPayInput): BackPayVerdict {
  if (input.decided) return { state: "DECIDED" };
  const posted = input.slips.filter((slip) => slip.status === "POSTED");
  const full = posted.filter((slip) => slip.run.kind !== "CORRECTION" && slip.baseSalary > 0);
  const open = input.slips.filter((slip) => slip.run.kind !== "REGULAR" && isOpen(slip));

  if (full.length === 0) {
    if (open[0]) return { state: "IN_RUN", run: open[0].run, reason: null };
    if (input.suspended) return { state: "HELD", reason: `Payroll was suspended: ${input.suspended}` };
    const leftOut = input.slips.find((slip) => slip.status === "EXCLUDED" && slip.run.id === input.regularRun.id);
    if (leftOut && !leftOut.contractEnded) return { state: "HELD", reason: `Left out of ${leftOut.run.number}: ${leftOut.exclusionReason ?? "no reason given"}` };
    if (input.coverage) return /^(No contract|Their contract starts)/.test(input.coverage) ? { state: "NOTHING" } : { state: "HELD", reason: input.coverage };
    return { state: "OWED", kind: "MISSED", runKind: "OFF_CYCLE", source: input.regularRun };
  }

  // Paid, then the salary for some of those days was entered or changed.
  const paidFrom = full[0]!;
  const late = input.stepsEnteredAt.filter((at) => !paidFrom.run.postedAt || at > paidFrom.run.postedAt);
  if (late.length === 0) return { state: "NOTHING" };
  if (open[0]) return { state: "IN_RUN", run: open[0].run, reason: null };
  if (full.length > 1) return { state: "BY_HAND", run: full.at(-1)!.run, reason: "They were paid for this month on more than one run." };
  const corrected = posted.filter((slip) => slip.run.kind === "CORRECTION").map((slip) => slip.run).sort((a, b) => Number(a.postedAt) - Number(b.postedAt)).at(-1);
  if (corrected) {
    // Comparing with the first payslip again would pay the first correction twice.
    return late.some((at) => corrected.postedAt && at > corrected.postedAt)
      ? { state: "BY_HAND", run: corrected, reason: "It was corrected once already, and the salary changed again after that." }
      : { state: "PAID", run: corrected, reason: null };
  }
  return { state: "OWED", kind: "SHORT", runKind: "CORRECTION", source: paidFrom.run };
}

/* ── Taxed when paid (Pay rules: back pay WHEN_PAID) ─────────────────────── */

type SlipAmounts = {
  grossPay: number;
  monthlyTaxableEarnings: number;
  deductions: ReadonlyArray<{ label: string; code?: string | null; amount: number }>;
};

const cents = (value: number) => Math.round(value * 100) / 100;
const unpaidLeave = (slip: SlipAmounts) =>
  slip.deductions.filter((line) => (line.code ?? "") === "UNPAID_LEAVE" || /unpaid leave|at reduced pay/i.test(line.label)).reduce((sum, line) => sum + line.amount, 0);

/**
 * What a month comes to before PAYE, NIS, Health Surcharge and other
 * deductions: what it should have paid less what it did (null: not paid at
 * all), and the taxed part of that. Loans and the like are not back pay.
 */
export function backPayOwed(should: SlipAmounts, paid: SlipAmounts | null): { amount: number; taxable: number } {
  const was = paid ? paid.grossPay - unpaidLeave(paid) : 0;
  const amount = cents(should.grossPay - unpaidLeave(should) - was);
  const taxable = cents(should.monthlyTaxableEarnings - (paid?.monthlyTaxableEarnings ?? 0));
  return { amount, taxable: Math.min(Math.max(taxable, 0), Math.max(amount, 0)) };
}

/** A month settled on the next regular payslip and not paid yet. */
export type BackPayDue = {
  decisionId: string;
  periodName: string;
  /** Last day of the month it is for, "YYYY-MM-DD". */
  periodEnd: string;
  /** Tax year of the month it is for. */
  year: number;
  amount: number;
  taxable: number;
};

export type BackPayLine = { decisionId: string; label: string; amount: number; isTaxable: boolean; detail: string };

/** Lines for a payslip from `periodStart` in tax year `year`: only months before it. */
export function backPayLines(due: readonly BackPayDue[], payslip: { periodStart: string; year: number }): BackPayLine[] {
  return [...due]
    .filter((month) => month.periodEnd < payslip.periodStart)
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd))
    .flatMap((month) => {
      const label = `Back pay for ${month.periodName}${month.year < payslip.year ? " (earlier year)" : ""}`;
      const untaxed = cents(month.amount - month.taxable);
      const detail = "Taxed when paid (Pay rules)";
      return [
        ...(month.taxable > 0 ? [{ decisionId: month.decisionId, label, amount: month.taxable, isTaxable: true, detail }] : []),
        ...(untaxed > 0 ? [{ decisionId: month.decisionId, label: `${label}, not taxed`, amount: untaxed, isTaxable: false, detail: "Part not taxed, like the allowance it comes from" }] : []),
      ];
    });
}
