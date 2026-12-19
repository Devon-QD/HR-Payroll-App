/** Resource spending report: the period and how a row adds up (pure). */

export const SPENDING_PERIODS = ["this-year", "last-year", "12-months", "all"] as const;
export type SpendingPeriod = (typeof SPENDING_PERIODS)[number];
export const SPENDING_PERIOD_LABELS: Record<SpendingPeriod, string> = {
  "this-year": "This year",
  "last-year": "Last year",
  "12-months": "Last 12 months",
  all: "All time (cost of ownership)",
};

export function parseSpendingPeriod(value: string | null | undefined): SpendingPeriod {
  return (SPENDING_PERIODS as readonly string[]).includes(value ?? "") ? (value as SpendingPeriod) : "this-year";
}

/** Inclusive ISO date range; null bounds mean open (all time). */
export function spendingRange(period: SpendingPeriod, today: string): { from: string | null; to: string | null } {
  const year = Number(today.slice(0, 4));
  if (period === "this-year") return { from: `${year}-01-01`, to: today };
  if (period === "last-year") return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  if (period === "12-months") {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    d.setUTCDate(d.getUTCDate() + 1);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  return { from: null, to: null };
}

export function inRange(iso: string | null, range: { from: string | null; to: string | null }): boolean {
  if (!iso) return false;
  return (!range.from || iso >= range.from) && (!range.to || iso <= range.to);
}

const cents = (n: number) => Math.round(n * 100) / 100;

export type SpendingParts = { acquisition: number; maintenance: number; consumables: number | null };

export function spendingTotal(p: SpendingParts): number {
  return cents(p.acquisition + p.maintenance + (p.consumables ?? 0));
}
