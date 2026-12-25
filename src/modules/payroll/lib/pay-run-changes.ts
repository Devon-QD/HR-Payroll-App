/**
 * "Who changed since December": one line per person whose net pay moved or
 * whose pay has something new on it (leave, overtime, an amount set by hand),
 * with why. Uses what the run already worked out; nothing is calculated again.
 *
 * Client-safe: pure.
 */
import type { PayRunChangeDigest } from "@/src/modules/payroll/lib/pay-run-change-digest";
import type { PayVarianceFlag } from "@/src/modules/payroll/lib/pay-variance";

export type PayRunChangeRow = {
  employeeId: string;
  name: string;
  /** Null: never paid here before, or not compared (a correction run). */
  before: number | null;
  now: number | null;
  difference: number | null;
  why: string;
  /** Approving asks for a note about this one. */
  needsNote: boolean;
};

export function payRunChangeRows(flags: readonly PayVarianceFlag[], digest: PayRunChangeDigest): PayRunChangeRow[] {
  const reasons = new Map<string, { name: string; details: string[] }>();
  for (const category of digest.categories) {
    // Readiness warnings are in the problem list.
    if (category.key === "readiness") continue;
    for (const example of category.examples) {
      const found = reasons.get(example.employeeId) ?? { name: example.employeeName, details: [] };
      if (!found.details.includes(example.detail)) found.details.push(example.detail);
      reasons.set(example.employeeId, found);
    }
  }
  const compared = new Set(flags.map((flag) => flag.employeeId));
  const rows = flags
    .filter((flag) => flag.deltaNet !== 0 || flag.requiresExplanation || reasons.has(flag.employeeId))
    .map((flag): PayRunChangeRow => {
      const isNew = flag.reason === "NEW";
      const details = [...(isNew ? ["First pay here"] : []), ...(reasons.get(flag.employeeId)?.details ?? [])];
      return {
        employeeId: flag.employeeId,
        name: flag.employeeName,
        before: isNew ? null : flag.priorNet,
        now: flag.currentNet,
        difference: flag.deltaNet,
        why: details.join(". ") || (flag.requiresExplanation ? "Check the payslip" : "Small change"),
        needsNote: flag.requiresExplanation,
      };
    });
  for (const [employeeId, { name, details }] of reasons) {
    if (!compared.has(employeeId)) rows.push({ employeeId, name, before: null, now: null, difference: null, why: details.join(". "), needsNote: false });
  }
  return rows.sort(
    (a, b) =>
      Number(b.needsNote) - Number(a.needsNote) ||
      Math.abs(b.difference ?? 0) - Math.abs(a.difference ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

/** "1,200.00 more", "310.00 less" or "Same". */
export function amountChange(now: number, before: number): string {
  const cents = Math.round(now * 100) - Math.round(before * 100);
  if (cents === 0) return "Same";
  const amount = (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${amount} ${cents > 0 ? "more" : "less"}`;
}
