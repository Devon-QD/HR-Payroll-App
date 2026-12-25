/**
 * Readiness, arranged by what is wrong: one line per kind of problem with the
 * people under it and the button that fixes it. Someone with two things to
 * check is under both; someone who can't be paid is only under that.
 *
 * Client-safe: pure.
 */
import type { PayrollReadinessRow } from "@/src/modules/payroll/lib/payroll-readiness-types";
import { isBankingReadinessIssue } from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";
import { readinessState, shortReadinessIssue, type PayrollReadinessView } from "@/src/modules/payroll/lib/payroll-readiness-view";
import { fixableTaxProfileYear, taxProfileHref } from "@/src/modules/payroll/lib/tax-profile-year";

type Row = Pick<PayrollReadinessRow, "employeeId" | "displayName" | "isReady" | "blockingIssues" | "softWarnings">;

export type ReadinessFix = { label: string; href: string };
export type ReadinessGroupEntry<T extends Row> = {
  row: T;
  /** What is wrong for this person, when the group title doesn't already say it. */
  issue: string | null;
  /** Where payroll fixes it; null when it is not payroll's to fix. */
  fix: ReadinessFix | null;
};
export type ReadinessGroup<T extends Row> = {
  key: string;
  tone: "blocked" | "check" | "ready";
  title: string;
  hint: string;
  entries: ReadinessGroupEntry<T>[];
};

const payDetails = (row: Row, issue: string): ReadinessFix => ({
  label: isBankingReadinessIssue(issue) ? "Fix bank details" : "Fix pay details",
  href: `/payroll/employees/${row.employeeId}`,
});

export function readinessGroups<T extends Row>(rows: readonly T[], view: PayrollReadinessView = "all", todayKey?: string): ReadinessGroup<T>[] {
  const blocked: ReadinessGroupEntry<T>[] = [];
  const ready: ReadinessGroupEntry<T>[] = [];
  const td1 = new Map<string, ReadinessGroupEntry<T>[]>();
  const file: ReadinessGroupEntry<T>[] = [];
  const other: ReadinessGroupEntry<T>[] = [];

  for (const row of rows) {
    const state = readinessState(row);
    if (state === "ready") ready.push({ row, issue: null, fix: null });
    if (state === "blocked") {
      blocked.push({
        row,
        issue: [...row.blockingIssues, ...row.softWarnings].map(shortReadinessIssue).join(" · ") || null,
        fix: payDetails(row, row.blockingIssues[0] ?? ""),
      });
    }
    if (state !== "check") continue;
    const seenElsewhere: string[] = [];
    for (const warning of row.softWarnings) {
      const short = shortReadinessIssue(warning);
      if (/^No \d{4} TD1$/.test(short)) {
        const year = fixableTaxProfileYear(warning, todayKey);
        const entry = { row, issue: null, fix: year == null ? null : { label: "Record TD1", href: taxProfileHref(row.employeeId, year) } };
        td1.set(short, [...(td1.get(short) ?? []), entry]);
      } else if (short.startsWith("Employee file")) {
        file.push({ row, issue: `${short.replace("Employee file ", "")} parts done`, fix: null });
      } else {
        seenElsewhere.push(short);
      }
    }
    if (seenElsewhere.length > 0) {
      other.push({ row, issue: seenElsewhere.join(" · "), fix: { label: "Open pay details", href: `/payroll/employees/${row.employeeId}` } });
    }
  }

  const groups: ReadinessGroup<T>[] = [
    { key: "blocked", tone: "blocked", title: "Can't be paid", hint: "Left out of pay runs until fixed", entries: blocked },
    ...[...td1].sort(([a], [b]) => a.localeCompare(b)).map(
      ([title, entries]): ReadinessGroup<T> => ({ key: `td1-${title.slice(3, 7)}`, tone: "check", title, hint: "They can be paid, but PAYE is higher until it is recorded", entries }),
    ),
    { key: "other", tone: "check", title: "Pay details to check", hint: "They can be paid as they are", entries: other },
    { key: "file", tone: "check", title: "Employee file not finished", hint: "HR to finish. This does not hold up pay", entries: file },
    { key: "ready", tone: "ready", title: "Ready", hint: "Nothing to do", entries: ready },
  ];
  return groups.filter((group) => group.entries.length > 0 && (view === "all" || group.tone === view));
}
