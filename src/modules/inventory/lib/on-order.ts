/** What is ordered and has not arrived yet. Pure, shared by pages, actions and tests. */
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

/** What is coming for one stock item, in its base unit. */
export type OnOrder = {
  /** Approved and still to arrive. */
  approved: number;
  /** On a requisition nobody has approved yet. */
  waiting: number;
  orders: { recordId: string; reference: string; left: number; approved: boolean; neededBy: string | null }[];
};

export type OrderLine = { ordered: number; arrived: number; closed: boolean };

const milli = (n: number) => Math.round(n * 1000);

/** Still to come. More than was ordered, or a closed line, leaves nothing. */
export function leftOf(line: OrderLine): number {
  return line.closed ? 0 : Math.max(0, milli(line.ordered) - milli(line.arrived)) / 1000;
}

/** Everything coming, approved or not, so nobody orders it twice. */
export function comingOf(onOrder: OnOrder | null | undefined): number {
  return onOrder ? (milli(onOrder.approved) + milli(onOrder.waiting)) / 1000 : 0;
}

/** "10 reams on order", "10 reams waiting for approval", or both. */
export function onOrderText(onOrder: OnOrder | null | undefined, unit: { name: string; plural: string | null }): string | null {
  if (!onOrder) return null;
  const parts = [
    onOrder.approved > 0 ? `${quantityLabel(onOrder.approved, unit)} on order` : null,
    onOrder.waiting > 0 ? `${quantityLabel(onOrder.waiting, unit)} waiting for approval` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Share what arrived over the order's lines for that item: the first line
 * with some still to come, then the next. More than was ordered goes on the
 * last one, so the record says what really came. Items not on the order are left out.
 */
export function shareArrivals(
  arrivals: readonly { itemId: string; quantity: number }[],
  lines: readonly (OrderLine & { id: string; itemId: string | null })[],
): { lineId: string; quantity: number }[] {
  const byItem = new Map<string, number>();
  for (const a of arrivals) byItem.set(a.itemId, (byItem.get(a.itemId) ?? 0) + milli(a.quantity));
  const out: { lineId: string; quantity: number }[] = [];
  for (const [itemId, total] of byItem) {
    const own = lines.filter((l) => l.itemId === itemId);
    if (own.length === 0) continue;
    let rest = total;
    const got = new Map<string, number>();
    for (const line of own) {
      const take = Math.min(rest, milli(leftOf(line)));
      if (take > 0) got.set(line.id, take);
      rest -= take;
    }
    if (rest > 0) {
      const last = own.at(-1)!;
      got.set(last.id, (got.get(last.id) ?? 0) + rest);
    }
    for (const [lineId, quantity] of got) out.push({ lineId, quantity: quantity / 1000 });
  }
  return out;
}
