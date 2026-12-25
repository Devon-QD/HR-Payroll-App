/**
 * The one next step for a pay run, in words. Pay runs and the run's own page
 * both show it, so they never say different things. Whether the viewer may
 * press the button is pay-run-moves.ts's business, not this one's.
 *
 * Client-safe: pure.
 */
import type { PayProblemGroup } from "@/src/modules/payroll/lib/pay-problem-groups";

export type PayRunNextStep = {
  /** Which of the five steps this is (1 to 5); 5 as well when all are done. */
  step: number;
  kind: "problems" | "approve" | "post" | "pay" | "done";
  title: string;
  detail: string;
};

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

/** "No TD1 recorded: 9 people" or "No TD1 recorded: Rowan Cruz". */
function groupLine(group: PayProblemGroup): string {
  const names = [...new Set(group.problems.map((problem) => problem.name).filter(Boolean))];
  if (names.length === 1) return `${group.title}: ${names[0]}`;
  return group.people > 0 ? `${group.title}: ${people(group.people)}` : group.title;
}

/** Kinds of problem to look at; notes are not problems. */
export function groupsToCheck(groups: readonly PayProblemGroup[]): PayProblemGroup[] {
  return groups.filter((group) => group.severity !== "info");
}

export function payRunNextStep(input: {
  status: string;
  groups: readonly PayProblemGroup[];
  /** After posting: what is next in paying and releasing, when known. */
  payNext?: string | null;
}): PayRunNextStep {
  const { status } = input;
  if (status === "APPROVED") {
    return { step: 4, kind: "post", title: "Post the paysheet", detail: "It is approved. Posting freezes the payslips for good." };
  }
  if (status === "POSTED") {
    return { step: 5, kind: "pay", title: "Pay people and release payslips", detail: input.payNext ? `Next: ${input.payNext}` : "It is posted. Make the bank file, then release the payslips." };
  }
  if (status === "RECONCILED" || status === "CLOSED") {
    return input.payNext
      ? { step: 5, kind: "pay", title: "Paid. One thing left", detail: input.payNext }
      : { step: 5, kind: "done", title: "Nothing left to do", detail: "This run is paid and finished." };
  }
  const checks = groupsToCheck(input.groups);
  if (checks.length === 0) {
    return { step: 3, kind: "approve", title: "Approve the paysheet", detail: "No problems found. A second person approves it." };
  }
  const blocked = new Set(checks.filter((group) => group.severity === "blocks").flatMap((group) => group.problems.map((problem) => problem.employeeId))).size;
  const lines = checks.slice(0, 2).map(groupLine);
  const more = checks.length - lines.length;
  return {
    step: 2,
    kind: "problems",
    title:
      blocked > 0
        ? `Fix ${people(blocked)} who can't be paid`
        : `Look at ${checks.length} ${checks.length === 1 ? "thing" : "things"}, then it can be approved`,
    detail: `${lines.join(". ")}.${more > 0 ? ` And ${more} more.` : ""}`,
  };
}
