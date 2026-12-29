/**
 * Stocktake rules: statuses, variance reasons, what must be true before a
 * count is sent for approval, and the stock changes approving it makes.
 * Quantities here are thousandths (milli), like the engine.
 */

export const STOCKTAKE_STATUSES = ["COUNTING", "SUBMITTED", "APPROVED", "CANCELLED"] as const;
export type StocktakeStatus = (typeof STOCKTAKE_STATUSES)[number];

export const STOCKTAKE_STATUS_LABELS: Record<StocktakeStatus, string> = {
  COUNTING: "Counting",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved",
  CANCELLED: "Cancelled",
};

export const VARIANCE_REASONS = ["MISCOUNT", "DAMAGED", "LOST", "UNRECORDED_ISSUE", "UNRECORDED_RECEIPT", "USED", "OTHER"] as const;
export type VarianceReason = (typeof VARIANCE_REASONS)[number];

export const VARIANCE_REASON_LABELS: Record<VarianceReason, string> = {
  MISCOUNT: "Counted wrong before",
  DAMAGED: "Damaged and thrown away",
  LOST: "Lost or missing",
  UNRECORDED_ISSUE: "Handed out without being recorded",
  UNRECORDED_RECEIPT: "Delivered without being recorded",
  USED: "Used (staff just take it)",
  OTHER: "Other (say in the note)",
};

export function isVarianceReason(value: unknown): value is VarianceReason {
  return typeof value === "string" && (VARIANCE_REASONS as readonly string[]).includes(value);
}

export type CountLine = {
  id: string;
  itemId: string;
  locationId: string;
  batchId: string | null;
  expected: number;
  counted: number | null;
  reason: string | null;
  note?: string | null;
};

/** Counted minus expected; null until counted. */
export function variance(line: Pick<CountLine, "expected" | "counted">): number | null {
  return line.counted === null ? null : line.counted - line.expected;
}

export type CountSummary = { lines: number; counted: number; matching: number; over: number; short: number; gained: number; lost: number };

export function summarize(lines: CountLine[]): CountSummary {
  const out: CountSummary = { lines: lines.length, counted: 0, matching: 0, over: 0, short: 0, gained: 0, lost: 0 };
  for (const line of lines) {
    const v = variance(line);
    if (v === null) continue;
    out.counted += 1;
    if (v === 0) out.matching += 1;
    else if (v > 0) {
      out.over += 1;
      out.gained += v;
    } else {
      out.short += 1;
      out.lost -= v;
    }
  }
  return out;
}

/** What stops a count from being sent for approval, in words; empty when ready. */
export function submitProblems(lines: CountLine[]): string[] {
  const problems: string[] = [];
  if (lines.length === 0) return ["There is nothing to count. Add the items found, or cancel the count."];
  const uncounted = lines.filter((l) => l.counted === null).length;
  if (uncounted) problems.push(`${uncounted} line${uncounted === 1 ? " is" : "s are"} not counted yet. Enter 0 for anything not there.`);
  const noReason = lines.filter((l) => {
    const v = variance(l);
    // More than expected can't have been used up.
    return v !== null && v !== 0 && (!isVarianceReason(l.reason) || (l.reason === "USED" && v > 0));
  }).length;
  if (noReason) problems.push(`${noReason} difference${noReason === 1 ? " needs" : "s need"} a reason.`);
  const otherWithoutNote = lines.filter((l) => l.reason === "OTHER" && variance(l) !== 0 && !l.note?.trim()).length;
  if (otherWithoutNote) problems.push(`${otherWithoutNote} line${otherWithoutNote === 1 ? "" : "s"} with "Other" need${otherWithoutNote === 1 ? "s" : ""} a note.`);
  return problems;
}

export type PostingLine = { lineId: string; itemId: string; locationId: string; batchId: string | null; quantity: number; direction: "add" | "remove"; reason: string | null; used: boolean };

/** The stock changes approving the count makes: one per line that differs. */
export function postingLines(lines: CountLine[]): PostingLine[] {
  const out: PostingLine[] = [];
  for (const line of lines) {
    const v = variance(line);
    if (v === null || v === 0) continue;
    out.push({
      lineId: line.id,
      itemId: line.itemId,
      locationId: line.locationId,
      batchId: line.batchId,
      quantity: Math.abs(v),
      direction: v > 0 ? "add" : "remove",
      reason: isVarianceReason(line.reason) ? VARIANCE_REASON_LABELS[line.reason] : null,
      used: v < 0 && line.reason === "USED",
    });
  }
  return out;
}

/**
 * Lines whose stock moved after the count started (the expected figure is
 * stale): approving them would double-count, so they are counted again.
 */
export function staleLines(lines: CountLine[], current: Map<string, number>, key: (l: CountLine) => string): CountLine[] {
  return lines.filter((l) => (current.get(key(l)) ?? 0) !== l.expected);
}

/** Two counts over the same place at once would fight over the same stock. */
export function scopesOverlap(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return true;
  const set = new Set(a);
  return b.some((id) => set.has(id));
}
