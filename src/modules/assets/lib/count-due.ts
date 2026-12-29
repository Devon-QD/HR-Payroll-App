/**
 * What is due to be counted, for every register: what staff just take (a
 * quick count), other supplies (a full count) and equipment (seeing each one).
 * Days are YYYY-MM-DD. Pure, client-safe.
 */
export const COUNT_KINDS = ["selfServe", "supplies", "equipment"] as const;
export type CountKind = (typeof COUNT_KINDS)[number];

export const COUNT_KIND_LABELS: Record<CountKind, string> = { selfServe: "What staff take", supplies: "Other supplies", equipment: "Equipment" };
export const COUNT_COLUMN = { selfServe: "countSelfServeMonths", supplies: "countSuppliesMonths", equipment: "checkEquipmentMonths" } as const satisfies Record<CountKind, string>;

/** Months between counts to choose from; 0 = never. */
export const COUNT_EVERY = [1, 2, 3, 6, 12, 0] as const;
const USUAL: Record<CountKind, number> = { selfServe: 1, supplies: 3, equipment: 12 };

export const everyText = (months: number) => (months === 0 ? "Never" : months === 1 ? "Every month" : months === 12 ? "Every year" : `Every ${months} months`);

/** The register's own times, or the usual ones. */
export const countEvery = (register: Partial<Record<(typeof COUNT_COLUMN)[CountKind], number | null>> | null): Record<CountKind, number> => ({
  selfServe: register?.countSelfServeMonths ?? USUAL.selfServe,
  supplies: register?.countSuppliesMonths ?? USUAL.supplies,
  equipment: register?.checkEquipmentMonths ?? USUAL.equipment,
});

/** The same day some months later, or the month's last day when it is shorter. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}

export type CountedThing = { /** Last counted or seen. */ last: string | null; /** Kept since. */ since: string };
export type CountRow = { kind: CountKind; every: number; total: number; /** Counted within the time chosen. */ done: number; due: boolean; dueOn: string };

/**
 * One line of the list. It is due when the thing counted longest ago (or
 * never, since it was added) has passed its time; so something added
 * yesterday does not make the whole register late.
 */
export function countRow(kind: CountKind, every: number, things: readonly CountedThing[], today: string): CountRow | null {
  if (every === 0 || things.length === 0) return null;
  const next = things.map((thing) => addMonths(thing.last ?? thing.since, every)).sort();
  return { kind, every, total: things.length, done: things.filter((thing) => thing.last && addMonths(thing.last, every) > today).length, due: next[0]! <= today, dueOn: next[0]! };
}
