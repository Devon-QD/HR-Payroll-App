import type { PayrollReadinessRow } from "@/src/modules/payroll/lib/payroll-readiness-types";
import { isBankingReadinessIssue } from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";
import { fixableTaxProfileYear, taxProfileHref } from "@/src/modules/payroll/lib/tax-profile-year";

/** Each person is in exactly one of blocked, check and ready. */
export type PayrollReadinessState = "blocked" | "check" | "ready";
export type PayrollReadinessView = "all" | PayrollReadinessState;

type Row = Pick<PayrollReadinessRow, "employeeId" | "isReady" | "blockingIssues" | "softWarnings">;

export function parseReadinessView(value: string | undefined): PayrollReadinessView {
  return value === "blocked" || value === "check" || value === "ready" ? value : "all";
}

export function readinessState(row: Pick<Row, "isReady" | "softWarnings">): PayrollReadinessState {
  if (!row.isReady) return "blocked";
  return row.softWarnings.length > 0 ? "check" : "ready";
}

const ORDER: Record<PayrollReadinessState, number> = { blocked: 0, check: 1, ready: 2 };

/** Who can't be paid first, then who has something to check. Keeps name order inside each. */
export function sortByReadiness<T extends Row>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => ORDER[readinessState(a)] - ORDER[readinessState(b)]);
}

/** What to fix: what stops payment, then the rest. */
export function readinessIssues(row: Row): string[] {
  return [...(row.isReady ? [] : row.blockingIssues), ...row.softWarnings];
}

/** The long notices as a few words; anything else as written. */
export function shortReadinessIssue(issue: string): string {
  const year =
    /^(\d{4}) tax profile has no TD1 recorded/.exec(issue)?.[1] ??
    /^No (\d{4}) tax profile \/ TD1 on file/.exec(issue)?.[1];
  if (year) return `No ${year} TD1`;
  const file = /^Employee file incomplete \((\d+ of \d+)\)/.exec(issue)?.[1];
  return file ? `Employee file ${file}` : issue.replace(/\.$/, "");
}

/** The one button for the row: the first thing that can be fixed from payroll. */
export function readinessNextStep(row: Row, todayKey?: string): { label: string; href: string } | null {
  if (!row.isReady) {
    return {
      label: row.blockingIssues.length > 0 && isBankingReadinessIssue(row.blockingIssues[0]!) ? "Fix bank details" : "Fix pay details",
      href: `/payroll/employees/${row.employeeId}`,
    };
  }
  for (const warning of row.softWarnings) {
    const year = fixableTaxProfileYear(warning, todayKey);
    if (year != null) return { label: "Record TD1", href: taxProfileHref(row.employeeId, year) };
  }
  return null;
}
