/** What an asset has cost so far, and when replacing may be cheaper. Pure. */

export type CostInput = {
  /** Null when it was never recorded or is unknown. */
  purchase: number | null;
  estimated: boolean;
  visits: { kind: string; performedOn: string; cost: number | null }[];
  /** Supplies issued to it; null when the viewer may not see stock costs. */
  supplies: number | null;
  /** Received, else bought. */
  start: string | null;
  /** The day it stopped being used, else today. */
  until: string;
  inUse: boolean;
};

export type AssetCost = {
  purchase: number | null;
  repairs: number;
  service: number;
  supplies: number | null;
  /** Everything recorded; null when nothing is. */
  total: number | null;
  /** Once it has been here a year. */
  perYear: number | null;
  /** Set when repairs say replacing may be cheaper. */
  replace: string | null;
};

const cents = (n: number) => Math.round(n * 100) / 100;
const DAY = 86_400_000;
/** Half the price in repairs within a year is the usual sign. */
export const REPLACE_SHARE = 0.5;

export function assetCost(input: CostInput): AssetCost {
  const sum = (rows: CostInput["visits"]) => cents(rows.reduce((n, v) => n + (v.cost ?? 0), 0));
  const repairVisits = input.visits.filter((v) => v.kind === "REPAIR");
  const repairs = sum(repairVisits);
  const service = sum(input.visits.filter((v) => v.kind !== "REPAIR"));
  const known = input.purchase !== null || repairs > 0 || service > 0 || (input.supplies ?? 0) > 0;
  const total = known ? cents((input.purchase ?? 0) + repairs + service + (input.supplies ?? 0)) : null;
  const days = input.start ? Math.round((Date.parse(input.until) - Date.parse(input.start)) / DAY) : 0;
  // Without the price it would look cheaper than it is.
  const perYear = total !== null && input.purchase !== null && days >= 365 ? cents(total / (days / 365.25)) : null;

  let replace: string | null = null;
  if (input.inUse && input.purchase !== null && input.purchase > 0) {
    const yearAgo = new Date(Date.parse(input.until) - 365 * DAY).toISOString().slice(0, 10);
    const lately = sum(repairVisits.filter((v) => v.performedOn > yearAgo));
    const about = input.estimated ? "about " : "";
    if (lately >= input.purchase * REPLACE_SHARE) replace = `Repairs in the last 12 months cost ${about}${Math.round((lately / input.purchase) * 100)}% of its price. Replacing it may be cheaper.`;
    else if (repairs >= input.purchase) replace = `Its repairs have cost ${about}as much as it did. Replacing it may be cheaper.`;
  }
  return { purchase: input.purchase, repairs, service, supplies: input.supplies, total, perYear, replace };
}
