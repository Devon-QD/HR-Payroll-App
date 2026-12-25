/**
 * The pay run's problem list, grouped for reading: one line per kind of
 * problem with the people under it, instead of one line per person. The list
 * itself (pay-problems.ts) stays the one source; this only arranges it.
 *
 * Client-safe: pure.
 */
import {
  SEVERITY_ORDER,
  type PayProblem,
  type PayProblemCode,
  type ProblemSeverity,
} from "@/src/modules/payroll/lib/pay-problems";
import type { PayRunChangeDigest } from "@/src/modules/payroll/lib/pay-run-change-digest";
import type { PayVarianceFlag } from "@/src/modules/payroll/lib/pay-variance";

export type PayProblemGroup = {
  code: PayProblemCode;
  title: string;
  hint: string;
  severity: ProblemSeverity;
  /** Different people in the group; 0 when it is about the whole run. */
  people: number;
  problems: PayProblem[];
  /** Set when every line says the same thing, so it is shown once. */
  sharedReason: string | null;
};

/** In reading order (after what stops the run). */
const GROUP_TEXT: Record<PayProblemCode, { title: string; hint: string }> = {
  NOT_READY: { title: "Can't be paid yet", hint: "Fix these before approving" },
  NET_PAY_CHANGE: { title: "Net pay changed a lot", hint: "Say why when you approve" },
  NO_TD1: { title: "No TD1 recorded", hint: "PAYE is higher until it is recorded" },
  PAYE_SET_BY_HAND: { title: "PAYE set by hand looks high", hint: "More than the app works out" },
  BANK_CHANGED_AFTER_FILE: { title: "Bank details changed after the payment file", hint: "Check the file pays the right account" },
  CONTRACT_ENDED: { title: "Not on this run", hint: "Check nobody is missed" },
  HOURS_NOT_APPROVED: { title: "Hours not approved", hint: "These people are not on this run yet" },
  DUTY_OPEN: { title: "Assumption of duty not signed", hint: "Check with HR that they are at work" },
  MINIMUM_WAGE: { title: "Below the minimum wage", hint: "Check the contract" },
  NIS_BELOW_FLOOR: { title: "Too low for NIS", hint: "No NIS is deducted for them" },
  READINESS: { title: "Pay details to check", hint: "These don't stop payment" },
  NIS_TOP_CLASS: { title: "Top NIS class", hint: "Nothing to do" },
};

const GROUP_ORDER = Object.keys(GROUP_TEXT) as PayProblemCode[];

export function groupPayProblems(problems: readonly PayProblem[]): PayProblemGroup[] {
  const byKey = new Map<string, PayProblem[]>();
  for (const problem of problems) {
    const key = `${problem.severity}:${problem.code}`;
    byKey.set(key, [...(byKey.get(key) ?? []), problem]);
  }
  return [...byKey.values()]
    .map((rows): PayProblemGroup => {
      const { code, severity, reason } = rows[0]!;
      return {
        code,
        severity,
        ...GROUP_TEXT[code],
        people: new Set(rows.map((row) => row.employeeId).filter(Boolean)).size,
        problems: rows,
        sharedReason: rows.length > 1 && rows.every((row) => row.reason === reason) ? reason : null,
      };
    })
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
        GROUP_ORDER.indexOf(a.code) - GROUP_ORDER.indexOf(b.code),
    );
}

const WHY_CATEGORIES = new Set(["statutory", "leave", "overtime", "bonus", "other"]);

/** Why someone's net pay moved, from what the run already knows about them. */
export function netPayChangeReason(flag: PayVarianceFlag, digest: PayRunChangeDigest): string {
  if (flag.reason === "NEW") return "First pay here";
  const found = digest.categories
    .filter((category) => WHY_CATEGORIES.has(category.key))
    .flatMap((category) =>
      category.examples
        .filter((example) => example.employeeId === flag.employeeId)
        // "PAYE started: $0.00 → $1,175.00" and "Overtime · 500.00": the kind is enough here.
        .map((example) => example.detail.split(/: | · /)[0]!),
    );
  return found.length > 0 ? [...new Set(found)].join(", ") : "Check the payslip";
}
