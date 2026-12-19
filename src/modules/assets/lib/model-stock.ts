/**
 * How many machines of one model are on the shelf, out with people or
 * offices, or away (repair, waiting to be checked), and where the shelf
 * ones are. Lost, stolen and retired machines are left out of the count.
 */

export type ModelStockInput = { status: string; place: string | null };

export type ModelStock = {
  inStore: number;
  deployed: number;
  away: number;
  /** Where the in-store machines are, largest first. */
  storePlaces: { place: string; count: number }[];
};

export function summarizeModelStock(rows: ModelStockInput[]): ModelStock {
  let inStore = 0;
  let deployed = 0;
  let away = 0;
  const places = new Map<string, number>();
  for (const r of rows) {
    if (r.status === "AVAILABLE") {
      inStore += 1;
      const place = r.place?.trim() || "Not placed";
      places.set(place, (places.get(place) ?? 0) + 1);
    } else if (r.status === "ASSIGNED") deployed += 1;
    else if (r.status === "IN_REPAIR" || r.status === "AWAITING_CHECK") away += 1;
  }
  const storePlaces = [...places].map(([place, count]) => ({ place, count })).sort((a, b) => b.count - a.count || a.place.localeCompare(b.place));
  return { inStore, deployed, away, storePlaces };
}

export function modelStockLine(s: ModelStock): string {
  return [`${s.inStore} in store`, `${s.deployed} deployed`, s.away ? `${s.away} in repair or being checked` : null].filter(Boolean).join(" · ");
}
