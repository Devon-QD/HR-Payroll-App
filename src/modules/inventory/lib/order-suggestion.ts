/**
 * How much to order, worked out from real use, delivery time and what is
 * left. Levels somebody typed always win where they are set. Pure.
 */
import { quantityLabel, suggestedOrder, type Levels, type StockStatus } from "@/src/modules/inventory/lib/levels";

type Unit = { name: string; plural: string | null };

/** Issues that stand, by month ("2026-03"), over the year looked at. */
export type UseFacts = {
  months: { month: string; quantity: number }[];
  issues: number;
  /** First day anything happened to this item. */
  since: string | null;
  leadTimeDays: number | null;
  /** Staff just take it, so only a count says what is left. */
  selfServe: boolean;
  lastCounted: string | null;
};

export type OrderAdvice = {
  /** Null when there is no amount to suggest yet. */
  amount: number | null;
  from: "levels" | "use";
  /** The sum, one plain sentence each. */
  why: string[];
  /** Asks for a quick count first. */
  countFirst: boolean;
};

/** Enough for this long once it arrives. */
export const COVER_DAYS = 90;
/** Used when no delivery time is recorded, and always kept on top of it. */
export const LEAD_DAYS_ASSUMED = 14;
export const SPARE_DAYS = 14;
/** Less history than this says little. */
const HISTORY_DAYS = 60;
const HISTORY_ISSUES = 2;
/** A count of stock staff just take is old after this. */
export const COUNT_OLD_DAYS = 60;

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);
const show = (n: number) => n.toLocaleString("en-TT", { maximumFractionDigits: n < 10 ? 1 : 0 });
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Average use a day over the last year, or since the item was first used here. Null with too little history. */
export function dailyUse(facts: UseFacts, today: string): number | null {
  if (!facts.since || facts.issues < HISTORY_ISSUES) return null;
  const days = Math.min(365, daysBetween(facts.since, today));
  if (days < HISTORY_DAYS) return null;
  const total = facts.months.reduce((sum, m) => sum + m.quantity, 0);
  return total > 0 ? total / days : null;
}

/** The busiest month, when it is more than twice what the others average. */
export function unusualMonth(facts: UseFacts, today: string): { month: string; quantity: number; usual: number } | null {
  if (!facts.since) return null;
  const top = [...facts.months].sort((a, b) => b.quantity - a.quantity)[0];
  const others = Math.min(12, Math.max(1, Math.round(daysBetween(facts.since, today) / 30.4))) - 1;
  if (!top || others < 2) return null;
  const usual = (facts.months.reduce((sum, m) => sum + m.quantity, 0) - top.quantity) / others;
  return top.quantity >= 5 && top.quantity > usual * 2 ? { ...top, usual } : null;
}

export function orderAdvice(input: { available: number; levels: Levels | null; facts: UseFacts; unit: Unit; today: string }): OrderAdvice | null {
  const { available, levels, facts, unit, today } = input;
  const q = (n: number) => quantityLabel(n, unit);
  const perDay = dailyUse(facts, today);
  const lead = facts.leadTimeDays ?? LEAD_DAYS_ASSUMED;
  const typed = levels?.reorderAt ?? null;
  const due = typed !== null ? available <= typed : available <= 0 || (perDay !== null && available <= perDay * (lead + SPARE_DAYS));
  if (!due) return null;

  const countFirst = facts.selfServe && (facts.lastCounted === null || daysBetween(facts.lastCounted, today) > COUNT_OLD_DAYS);
  const count = countFirst
    ? [facts.lastCounted === null ? "This has never been counted. Do a quick count first, so the amount is right." : `This was last counted ${plural(daysBetween(facts.lastCounted, today), "day")} ago. Do a quick count first, so the amount is right.`]
    : [];
  const left = available <= 0 ? "none left" : `${q(available)} left`;

  const set = suggestedOrder(available, levels);
  if (set !== null) {
    const full = levels?.maxLevel != null && levels.maxLevel > available;
    return {
      amount: set,
      from: "levels",
      countFirst,
      why: [full ? `Your levels fill it up to ${q(levels!.maxLevel!)}, with ${left}.` : `Your levels order ${q(set)} each time.`, ...(perDay ? [`About ${show(perDay * 30.4)} a month is used.`] : []), ...count],
    };
  }
  if (perDay === null) return { amount: null, from: "use", countFirst, why: ["There is not enough history yet to work out an amount.", ...count] };

  const amount = Math.max(1, Math.ceil(perDay * (lead + COVER_DAYS) - Math.max(0, available)));
  const odd = unusualMonth(facts, today);
  return {
    amount,
    from: "use",
    countFirst,
    why: [
      `About ${show(perDay * 30.4)} a month is used, with ${left}.`,
      facts.leadTimeDays === null ? `No delivery time is recorded, so ${LEAD_DAYS_ASSUMED} days is used.` : `Delivery takes about ${plural(facts.leadTimeDays, "day")}.`,
      `${q(amount)} is enough until about ${Math.round(COVER_DAYS / 30)} months after it arrives.`,
      ...(odd ? [`${monthName(odd.month)} was unusual: ${show(odd.quantity)}, against about ${show(odd.usual)} in other months. It is counted, so order less if it won't happen again.`] : []),
      ...count,
    ],
  };
}

/** Without a typed reorder point, stock that use says is running out counts as "Reorder" too. */
export function statusWithAdvice(status: StockStatus, levels: Levels | null, advice: OrderAdvice | null): StockStatus {
  return advice && (levels?.reorderAt ?? null) === null && (status === "untracked" || status === "ok" || status === "early") ? "reorder" : status;
}
