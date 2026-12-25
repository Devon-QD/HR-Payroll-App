import type { PayrollReadinessRow } from "@/src/modules/payroll/lib/payroll-readiness-types";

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

/** The long notices as a few words; anything else as written. */
export function shortReadinessIssue(issue: string): string {
  const year =
    /^(\d{4}) tax profile has no TD1 recorded/.exec(issue)?.[1] ??
    /^No (\d{4}) tax profile \/ TD1 on file/.exec(issue)?.[1];
  if (year) return `No ${year} TD1`;
  const file = /^Employee file incomplete \((\d+ of \d+)\)/.exec(issue)?.[1];
  return file ? `Employee file ${file}` : issue.replace(/\.$/, "");
}
