/**
 * Pay runs arranged for reading: the month being worked on first, then one
 * line per past month with staff and board pay side by side.
 *
 * Client-safe: pure.
 */
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { effectivePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { isPayRunMutable, payRunStatusLabel } from "@/src/modules/payroll/lib/pay-run-lifecycle";

type Run = {
  id: string;
  status: string;
  runKind: "REGULAR" | "CORRECTION" | "OFF_CYCLE";
  payeeGroup: string | null;
  currency: string;
  totalGross: number;
  totalNet: number;
  period: { name: string; periodKey: string };
};

type Amounts = { gross: number; net: number };

export type PayRunMonth<T extends Run> = {
  /** Month and currency: two currencies are never added together. */
  key: string;
  name: string;
  year: string;
  currency: string;
  /** Everyone who isn't a board member. Null: no such run that month. */
  staff: Amounts | null;
  board: Amounts | null;
  statusLabel: string;
  /** Every run is closed or matched to the bank. */
  finished: boolean;
  /** "Includes 1 correction run", or null. */
  note: string | null;
  runs: T[];
};

const FINISHED = new Set(["RECONCILED", "CLOSED"]);
const byPeriod = (a: Run, b: Run) => a.period.periodKey.localeCompare(b.period.periodKey);
const groupRank = (run: Run) => (run.runKind === "REGULAR" ? 0 : 10) + (effectivePayRunPayeeGroup(run.payeeGroup) === "EMPLOYEE" ? 0 : 1);

/**
 * Open runs (draft or approved). `now` holds the runs of the month to work on:
 * the first open month from this month on, or the latest one when all are
 * older. The rest are `later`, so a forgotten draft is still seen.
 */
export function splitOpenRuns<T extends Run>(runs: readonly T[], monthKey: string): { now: T[]; later: T[]; past: T[] } {
  const open = runs.filter((run) => isPayRunMutable(run.status)).sort(byPeriod);
  const lead = (open.find((run) => run.period.periodKey.slice(0, 7) >= monthKey) ?? open.at(-1))?.period.periodKey;
  return {
    now: open.filter((run) => run.period.periodKey === lead).sort((a, b) => groupRank(a) - groupRank(b)),
    later: open.filter((run) => run.period.periodKey !== lead),
    past: runs.filter((run) => !isPayRunMutable(run.status)),
  };
}

function add(total: Amounts | null, run: Run): Amounts {
  return { gross: roundToCents((total?.gross ?? 0) + run.totalGross), net: roundToCents((total?.net ?? 0) + run.totalNet) };
}

/** One entry per month, newest first. */
export function payRunMonths<T extends Run>(runs: readonly T[]): PayRunMonth<T>[] {
  const byKey = new Map<string, T[]>();
  for (const run of runs) {
    const key = `${run.period.periodKey}:${run.currency}`;
    byKey.set(key, [...(byKey.get(key) ?? []), run]);
  }
  return [...byKey]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, members]) => {
      const sorted = [...members].sort((a, b) => groupRank(a) - groupRank(b));
      let staff: Amounts | null = null;
      let board: Amounts | null = null;
      for (const run of sorted) {
        if (effectivePayRunPayeeGroup(run.payeeGroup) === "BOARD") board = add(board, run);
        else staff = add(staff, run);
      }
      const count = (kind: Run["runKind"]) => sorted.filter((run) => run.runKind === kind).length;
      const extras = [
        [count("CORRECTION"), "correction run"],
        [count("OFF_CYCLE"), "off-cycle run"],
      ] as const;
      const notes = extras.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`);
      // The month is only as far along as its slowest run.
      const slowest = ["POSTED", "RECONCILED", "CLOSED"].find((status) => sorted.some((run) => run.status === status)) ?? sorted[0]!.status;
      return {
        key,
        name: sorted[0]!.period.name,
        year: sorted[0]!.period.periodKey.slice(0, 4),
        currency: sorted[0]!.currency,
        staff,
        board,
        statusLabel: payRunStatusLabel(slowest),
        finished: sorted.every((run) => FINISHED.has(run.status)),
        note: notes.length > 0 ? `Includes ${notes.join(" and ")}` : null,
        runs: sorted,
      };
    });
}

/** "2026-12" → "2027-01". */
export function monthAfter(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number) as [number, number];
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}
