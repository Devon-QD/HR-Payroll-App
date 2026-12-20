/**
 * Extended sick leave, step 4: the pure rules for deciding the pay class of
 * extended sick days. Dates are ISO days (YYYY-MM-DD), compared as strings.
 */

export type DecisionPeriod = { from: string; to: string; payClassId: string; stageNumber: number | null };
/** The extended days of one request: from its first extended day to its last day. */
export type ExtendedRange = { requestId: string; from: string; to: string };
/** What the policy proposed for some of those days. */
export type ProposedPart = { from: string; to: string; payClassId: string; stageNumber: number };
export type DecidedPeriod = DecisionPeriod & { id: string };

const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isoDay(value: Date | string): string {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS) + 1;
}

const overlaps = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from <= b.to && b.from <= a.to;

/** Null when the periods may be decided; otherwise what is wrong, for the person. */
export function checkDecisionPeriods(periods: readonly DecisionPeriod[], ranges: readonly ExtendedRange[], activeClassIds: ReadonlySet<string>): string | null {
  if (periods.length === 0) return "Add at least one period.";
  const sorted = [...periods].sort((a, b) => a.from.localeCompare(b.from));
  for (const [index, period] of sorted.entries()) {
    if (!ISO.test(period.from) || !ISO.test(period.to) || Number.isNaN(Date.parse(period.from)) || Number.isNaN(Date.parse(period.to))) return "Check the dates of each period.";
    if (period.to < period.from) return "A period ends before it starts.";
    if (!activeClassIds.has(period.payClassId)) return "Choose a pay class for each period.";
    if (!ranges.some((range) => range.from <= period.from && period.to <= range.to)) return "A period covers days that are not extended sick days in this case.";
    const next = sorted[index + 1];
    if (next && overlaps(period, next)) return "Two periods cover the same days.";
  }
  return null;
}

/**
 * Within the policy: every day the policy proposed a class for gets that class.
 * Days it proposed nothing for (past its last stage, or a policy where an
 * officer decides) may have any class. Anything else is an exception.
 */
export function isWithinPolicy(periods: readonly DecisionPeriod[], proposed: readonly ProposedPart[]): boolean {
  return periods.every((period) => proposed.every((part) => !overlaps(period, part) || part.payClassId === period.payClassId));
}

/**
 * A new decision replaces every decided period it touches. Where an old period
 * reaches outside the new one, that part stays decided as it was.
 */
export function replacePeriods(existing: readonly DecidedPeriod[], incoming: readonly DecisionPeriod[]): { replaceIds: string[]; remainders: DecisionPeriod[] } {
  const replaceIds: string[] = [];
  const remainders: DecisionPeriod[] = [];
  for (const old of existing) {
    if (!incoming.some((period) => overlaps(old, period))) continue;
    replaceIds.push(old.id);
    let pieces: { from: string; to: string }[] = [{ from: old.from, to: old.to }];
    for (const period of incoming) {
      pieces = pieces.flatMap((piece) => {
        if (!overlaps(piece, period)) return [piece];
        const left = period.from > piece.from ? [{ from: piece.from, to: addDays(period.from, -1) }] : [];
        const right = period.to < piece.to ? [{ from: addDays(period.to, 1), to: piece.to }] : [];
        return [...left, ...right];
      });
    }
    remainders.push(...pieces.map((piece) => ({ ...piece, payClassId: old.payClassId, stageNumber: old.stageNumber })));
  }
  return { replaceIds, remainders };
}

/** Extended days no decision covers yet, as stretches. */
export function undecidedStretches(ranges: readonly ExtendedRange[], decided: readonly { from: string; to: string }[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const range of [...ranges].sort((a, b) => a.from.localeCompare(b.from))) {
    let pieces = [{ from: range.from, to: range.to }];
    for (const period of decided) {
      pieces = pieces.flatMap((piece) => {
        if (!overlaps(piece, period)) return [piece];
        const left = period.from > piece.from ? [{ from: piece.from, to: addDays(period.from, -1) }] : [];
        const right = period.to < piece.to ? [{ from: addDays(period.to, 1), to: piece.to }] : [];
        return [...left, ...right];
      });
    }
    out.push(...pieces);
  }
  return out;
}

/** Facts the workflow's conditions may use for a decision. */
export function decisionFacts(periods: readonly DecisionPeriod[], payPercentOf: (payClassId: string) => number, input: { exception: boolean }) {
  const lowest = Math.min(...periods.map((period) => payPercentOf(period.payClassId)));
  return {
    payPercent: Number.isFinite(lowest) ? lowest : 0,
    days: periods.reduce((sum, period) => sum + daysBetween(period.from, period.to), 0),
    isException: input.exception,
    leaveCategory: "SICK",
  };
}
