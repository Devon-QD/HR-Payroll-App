/**
 * Pay engine step 4: one list of problems for a pay run.
 *
 * Every check that can hold up or question a pay run says what it found
 * the same way: a code, how serious it is, the person, a plain reason and
 * where to fix it. The pay run page, Finance home, Home and To do all show
 * this one list, so nothing is reported in one place and missed in another.
 *
 * Checks are rule-based (with about 20 people, statistics mislead). The
 * Trinidad and Tobago ones: no TD1, pay below the minimum wage, bank
 * details changed after the payment file was made, and contracts that
 * have ended.
 *
 * Client-safe: pure.
 */

import { fixableTaxProfileYear, taxProfileHref } from "@/src/modules/payroll/lib/tax-profile-year";

export type ProblemSeverity = "blocks" | "check" | "info";

export type PayProblemCode =
  | "NOT_READY"
  | "NO_TD1"
  | "READINESS"
  | "NET_PAY_CHANGE"
  | "CONTRACT_ENDED"
  | "HOURS_NOT_APPROVED"
  | "DUTY_OPEN"
  | "MINIMUM_WAGE"
  | "PAYE_SET_BY_HAND"
  | "NIS_BELOW_FLOOR"
  | "NIS_TOP_CLASS"
  | "BANK_CHANGED_AFTER_FILE"
  | "FINAL_PAY";

export type PayProblem = {
  code: PayProblemCode;
  severity: ProblemSeverity;
  employeeId: string | null;
  name: string | null;
  reason: string;
  fixHref: string | null;
  fixLabel: string | null;
};

export const SEVERITY_ORDER: Record<ProblemSeverity, number> = { blocks: 0, check: 1, info: 2 };

export const SEVERITY_LABEL: Record<ProblemSeverity, string> = {
  blocks: "Blocks",
  check: "Check",
  info: "Note",
};

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type PayRunProblemInputs = {
  runId: string;
  /** "2026-12": the month paid, for links to its hours. */
  periodKey?: string;
  /** People on the run, with what payroll readiness found. */
  people: Array<{ employeeId: string; name: string; blocking: string[]; warnings: string[] }>;
  variance: Array<{ employeeId: string; employeeName: string; priorNet: number; currentNet: number; deltaNet: number; reason: string }>;
  leftOut: Array<{ employeeId: string; name: string; reason: string }>;
  dutyOpen: Array<{ employeeId: string; name: string; expectedOn: string; returning: boolean }>;
  minimumWage: Array<{
    employeeId: string;
    name: string;
    hourly: number;
    minimum: number;
    hoursPerWeek: number;
    /** How the contract is paid; absent means a monthly salary. */
    basis?: "SALARIED" | "DAILY" | "HOURLY";
    hoursPerDay?: number;
    /** How a salary became an hourly rate, when not ×12÷52÷hours a week. */
    how?: string;
  }>;
  bankChanges: Array<{ employeeId: string; name: string; changedOn: string; fileMadeOn: string; batchNumber: string }>;
  /** Leavers whose final pay is not approved, or changed since. */
  finalPays?: Array<{ employeeId: string; name: string; caseId: string; state: "DECIDE" | "WAITING" | "CHANGED"; detail: string | null }>;
  /** PAYE typed in by hand that looks too high (absent for runs not open). */
  handSetPaye?: Array<{ employeeId: string; name: string; reason: string }>;
  /** NIS checks from the payslips on the run (absent for runs not open). */
  nis?: NisChecks;
};

export type NisChecks = {
  /** Normal NIS, earnings above nothing but below the lowest class: no NIS deducted. */
  belowFloor: Array<{ employeeId: string; name: string; earnings: number; floor: number; floorClass: string }>;
  /** People whose earnings are above where the top class starts: NIS stops there. */
  topClass: { count: number; classCode: string; from: number } | null;
};

const personHref = (employeeId: string) => `/payroll/employees/${employeeId}`;

/** True for the readiness wording about a missing TD1 (tax-year-readiness.ts). */
export function isTd1Warning(text: string): boolean {
  return /\bTD1\b/.test(text);
}

export function buildPayRunProblems(input: PayRunProblemInputs): PayProblem[] {
  const problems: PayProblem[] = [];
  const add = (problem: PayProblem) => problems.push(problem);

  for (const person of input.people) {
    for (const issue of person.blocking) {
      add({ code: "NOT_READY", severity: "blocks", employeeId: person.employeeId, name: person.name, reason: issue, fixHref: personHref(person.employeeId), fixLabel: "Fix pay details" });
    }
    for (const warning of person.warnings) {
      const td1 = isTd1Warning(warning);
      const td1Year = td1 ? fixableTaxProfileYear(warning) : null;
      add({
        code: td1 ? "NO_TD1" : "READINESS",
        severity: "check",
        employeeId: person.employeeId,
        name: person.name,
        reason: warning,
        // Opens the form at the year that is missing.
        fixHref: td1Year == null ? personHref(person.employeeId) : taxProfileHref(person.employeeId, td1Year),
        fixLabel: td1 ? "Record the TD1" : "Open pay details",
      });
    }
  }

  for (const flag of input.variance) {
    add({
      code: "NET_PAY_CHANGE",
      severity: "check",
      employeeId: flag.employeeId,
      name: flag.employeeName,
      reason:
        flag.reason === "NEW"
          ? `First pay here: net ${money(flag.currentNet)}. Say why when approving.`
          : `Net pay ${money(flag.priorNet)} last time, ${money(flag.currentNet)} now (${flag.deltaNet >= 0 ? "+" : ""}${money(flag.deltaNet)}). Say why when approving.`,
      fixHref: null,
      fixLabel: null,
    });
  }

  for (const person of input.leftOut) {
    if (/Hours for .+ are not approved yet\./.test(person.reason)) {
      add({
        code: "HOURS_NOT_APPROVED",
        severity: "check",
        employeeId: person.employeeId,
        name: person.name,
        reason: `Not on this run: ${person.reason}`,
        fixHref: `/payroll/hours/${person.employeeId}${input.periodKey ? `?month=${input.periodKey}` : ""}`,
        fixLabel: "Open hours",
      });
      continue;
    }
    add({ code: "CONTRACT_ENDED", severity: "check", employeeId: person.employeeId, name: person.name, reason: `Not on this run: ${person.reason}`, fixHref: personHref(person.employeeId), fixLabel: "Open" });
  }

  for (const form of input.dutyOpen) {
    add({
      code: "DUTY_OPEN",
      severity: "check",
      employeeId: form.employeeId,
      name: form.name,
      reason: `${form.returning ? "Due back" : "Due to start"} ${form.expectedOn}, and the assumption of duty is not signed. Check with HR that they are at work.`,
      fixHref: null,
      fixLabel: null,
    });
  }

  for (const row of input.minimumWage) {
    add({
      code: "MINIMUM_WAGE",
      severity: "check",
      employeeId: row.employeeId,
      name: row.name,
      reason:
        row.basis === "HOURLY"
          ? `Hourly rate of ${money(row.hourly)} is below the minimum wage of ${money(row.minimum)}.`
          : row.basis === "DAILY"
            ? `Daily rate works out at ${money(row.hourly)} an hour (${row.hoursPerDay ?? 8} hours a day), below the minimum wage of ${money(row.minimum)}.`
            : `Salary works out at ${money(row.hourly)} an hour (${row.how ?? `${row.hoursPerWeek} hours a week`}), below the minimum wage of ${money(row.minimum)}.`,
      fixHref: personHref(row.employeeId),
      fixLabel: "Check the contract",
    });
  }

  for (const row of input.bankChanges) {
    add({
      code: "BANK_CHANGED_AFTER_FILE",
      severity: "check",
      employeeId: row.employeeId,
      name: row.name,
      reason: `Bank details changed on ${row.changedOn}, after payment file ${row.batchNumber} was made on ${row.fileMadeOn}. Check the file pays the right account, or make it again.`,
      fixHref: `/payroll/runs/${input.runId}?tab=payments`,
      fixLabel: "Open payments",
    });
  }

  for (const row of input.finalPays ?? []) {
    add({
      code: "FINAL_PAY",
      // Sent or changed: approving the run is refused until it is settled.
      severity: row.state === "DECIDE" ? "check" : "blocks",
      employeeId: row.employeeId,
      name: row.name,
      reason:
        row.state === "DECIDE"
          ? "Leaving this month, and their final pay is not decided. This run pays salary and unused leave, takes the usual loan amount and adds no gratuity until it is."
          : row.state === "WAITING"
            ? "Their final pay is waiting for approval."
            : `Their final pay changed after it was approved: ${row.detail}. It has to be sent and approved again.`,
      fixHref: `/payroll/final-pay/${row.caseId}`,
      fixLabel: "Open final pay",
    });
  }

  for (const row of input.handSetPaye ?? []) {
    add({ code: "PAYE_SET_BY_HAND", severity: "check", employeeId: row.employeeId, name: row.name, reason: row.reason, fixHref: personHref(row.employeeId), fixLabel: "Check the PAYE" });
  }

  for (const row of input.nis?.belowFloor ?? []) {
    add({
      code: "NIS_BELOW_FLOOR",
      severity: "check",
      employeeId: row.employeeId,
      name: row.name,
      reason: `Earnings for NIS of ${money(row.earnings)} are below Class ${row.floorClass} (from ${money(row.floor)} a month), so no NIS is deducted or paid for them. Check their pay or hours are complete.`,
      fixHref: personHref(row.employeeId),
      fixLabel: "Open pay details",
    });
  }
  if (input.nis?.topClass && input.nis.topClass.count > 0) {
    const { count, classCode, from } = input.nis.topClass;
    add({
      code: "NIS_TOP_CLASS",
      severity: "info",
      employeeId: null,
      name: null,
      reason: `${count} ${count === 1 ? "person earns" : "people earn"} in the top NIS class (Class ${classCode}, from ${money(from)} a month). NIS stops there: earnings above it pay no more.`,
      fixHref: null,
      fixLabel: null,
    });
  }

  return problems.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (a.name ?? "").localeCompare(b.name ?? ""));
}

export type ProblemCounts = Record<ProblemSeverity, number>;

export function countProblems(problems: readonly PayProblem[]): ProblemCounts {
  const counts: ProblemCounts = { blocks: 0, check: 0, info: 0 };
  for (const problem of problems) counts[problem.severity] += 1;
  return counts;
}

/** "2 to fix, 3 to check" (notes are left out), or null when there is nothing. */
export function problemSummary(counts: ProblemCounts): string | null {
  const parts: string[] = [];
  if (counts.blocks > 0) parts.push(`${counts.blocks} to fix`);
  if (counts.check > 0) parts.push(`${counts.check} to check`);
  return parts.length > 0 ? parts.join(", ") : null;
}
