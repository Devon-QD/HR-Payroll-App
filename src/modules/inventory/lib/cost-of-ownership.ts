/** Consumable spend and cost of ownership for one asset, from what the ledger already holds. */

const DAY = 86_400_000;

/** Average days between issues, from two issues on; null before that. */
export function averageDaysBetween(dates: Date[]): number | null {
  const days = [...new Set(dates.map((d) => Math.floor(d.getTime() / DAY)))].sort((a, b) => a - b);
  if (days.length < 2) return null;
  return Math.round((days[days.length - 1] - days[0]) / (days.length - 1));
}

/** "about every 6 weeks" style wording for an interval in days. */
export function intervalLabel(days: number | null): string | null {
  if (days === null) return null;
  if (days <= 1) return "about daily";
  if (days < 14) return `about every ${days} days`;
  if (days < 61) return `about every ${Math.round(days / 7)} weeks`;
  if (days < 730) return `about every ${Math.round(days / 30.4)} months`;
  return `about every ${Math.round(days / 365)} years`;
}

export type IssueCost = { quantity: number; unitCost: number | null; at: Date };

export type ConsumableSpend = {
  /** Sum of quantity × cost where the cost is known (two decimals). */
  total: number;
  issues: number;
  /** Issues with no recorded cost, left out of the total. */
  uncosted: number;
  since: Date | null;
};

export function consumableSpend(lines: IssueCost[]): ConsumableSpend {
  let total = 0;
  let uncosted = 0;
  let since: Date | null = null;
  for (const l of lines) {
    if (l.unitCost === null) uncosted += 1;
    else total += l.quantity * l.unitCost;
    if (!since || l.at < since) since = l.at;
  }
  return { total: Math.round(total * 100) / 100, issues: lines.length, uncosted, since };
}

/** Purchase plus consumables plus maintenance; null when none is known. */
export function costOfOwnership(purchaseCost: number | null, spend: ConsumableSpend, maintenance = 0): number | null {
  if (purchaseCost === null && spend.issues - spend.uncosted === 0 && maintenance === 0) return null;
  return Math.round(((purchaseCost ?? 0) + spend.total + maintenance) * 100) / 100;
}
