/**
 * The one next step for a pay run, in words. Pay runs and the run's own page
 * both show it, so they never say different things. Whether the viewer may
 * press the button is pay-run-moves.ts's business, not this one's.
 *
 * Client-safe: pure.
 */
import { approverNames } from "@/src/modules/payroll/lib/pay-run-moves";
import type { PayProblemGroup } from "@/src/modules/payroll/lib/pay-problem-groups";
import { emailsText, payRunPayDone, releaseText, type PayRunPayFacts } from "@/src/modules/payroll/lib/pay-run-pay-facts";

/** Calculated, check, approve, post, bank, payslips, close. */
export const PAY_RUN_STEP_COUNT = 7;

export type PayRunNextStep = {
  /** Which of the seven steps this is (1 to 7); 7 as well when all are done. */
  step: number;
  kind: "problems" | "approve" | "post" | "bank" | "release" | "close" | "done";
  title: string;
  detail: string;
  /** Which tab of the run does it, when it isn't done on the overview. */
  tab?: "payments" | "payslips";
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
  /** After posting: the bank, the payslips. Null when they can't be read. */
  pay?: PayRunPayFacts | null;
  /** Once closed: what the tax offices are still owed, in words. */
  remitNext?: string | null;
  /** Other people who can approve it, by name, when known. */
  approvers?: readonly string[];
}): PayRunNextStep {
  const { status } = input;
  if (status === "APPROVED") {
    return { step: 4, kind: "post", title: "Post the paysheet", detail: "It is approved. Posting freezes the payslips for good." };
  }
  if (status === "CLOSED") {
    return input.remitNext
      ? { step: 7, kind: "done", title: "This run is closed", detail: `Still to do outside the run: ${input.remitNext}.` }
      : { step: 7, kind: "done", title: "Nothing left to do", detail: "This run is paid and closed." };
  }
  if (status === "POSTED" || status === "RECONCILED") {
    const pay = input.pay;
    if (!pay) return { step: 5, kind: "bank", tab: "payments", title: "Pay people and release payslips", detail: "It is posted. Send the payments to the bank, then release the payslips." };
    const done = payRunPayDone(status, pay);
    if (!pay.prepared) {
      return { step: 5, kind: "bank", tab: "payments", title: "Prepare the payments", detail: "This works out who is paid, where and how much, from the posted payslips." };
    }
    if (!done.bank) {
      return { step: 5, kind: "bank", tab: "payments", title: "Send the payments to the bank", detail: "Pay everyone on the bank's website with the Excel file, then mark it sent." };
    }
    if (!done.released) {
      return { step: 6, kind: "release", tab: "payslips", title: "Release the payslips", detail: `${releaseText(pay)}. People can't see a payslip until it is released.` };
    }
    const waiting = emailsText(pay);
    if (waiting) {
      return { step: 7, kind: "close", title: "Payslips are released", detail: `${waiting}. Close the run once they are sent, or sooner if you give a reason.` };
    }
    return {
      step: 7,
      kind: "close",
      title: "Close the run",
      detail: status === "RECONCILED" ? "Everyone is paid and the bank payments are matched." : "Everyone is paid. Match the bank payments first if they show on the statement.",
    };
  }
  const checks = groupsToCheck(input.groups);
  const who = approverNames(input.approvers ?? []);
  if (checks.length === 0) {
    return { step: 3, kind: "approve", title: "Approve the paysheet", detail: who ? `No problems found. ${who} can approve it.` : "No problems found. A second person approves it." };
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
