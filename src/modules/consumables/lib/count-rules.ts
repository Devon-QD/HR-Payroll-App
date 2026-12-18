/** Stock count rules (client-safe). */

export const COUNT_STATUS_LABELS: Record<string, string> = {
  OPEN: "Counting",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved",
  CANCELLED: "Cancelled",
};

export const COUNT_REASONS = ["Miscount before", "Not recorded when issued", "Damaged", "Found", "Missing", "Other"] as const;

/** What the count changes stock by: counted less what was expected; nothing while not counted. */
export function countDifference(expected: number, counted: number | null): number {
  return counted === null ? 0 : counted - expected;
}

export function countProgress(lines: readonly { counted: number | null }[]): { done: number; total: number } {
  return { done: lines.filter((l) => l.counted !== null).length, total: lines.length };
}
