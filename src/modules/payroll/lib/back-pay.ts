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
