/**
 * Starter kits: what a new person usually gets, as stock items with a number
 * and kinds of equipment to choose from. Client-safe and pure.
 */
export type KitLine = { kind: "item" | "asset"; id: string; quantity: number };

export const KIT_LINES_MAX = 40;

/** Reads saved or sent lines; null when anything is not as expected. The same thing twice is added up. */
export function parseKitLines(value: unknown): KitLine[] | null {
  if (!Array.isArray(value) || value.length > KIT_LINES_MAX) return null;
  const out = new Map<string, KitLine>();
  for (const row of value as Array<Record<string, unknown> | null>) {
    if (!row || (row.kind !== "item" && row.kind !== "asset") || typeof row.id !== "string" || !row.id) return null;
    const quantity = Number(row.quantity);
    // Equipment is handed over one by one; supplies may be a part of a unit.
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000 || (row.kind === "asset" && (!Number.isInteger(quantity) || quantity > 20))) return null;
    const key = `${row.kind}:${row.id}`;
    const same = out.get(key);
    out.set(key, { kind: row.kind, id: row.id, quantity: quantity + (same?.quantity ?? 0) });
  }
  return [...out.values()];
}

/** Equipment still to choose: each kind the kit asks for, less what is on the ticket already. */
export function stillToChoose<W extends { categoryIds: readonly string[]; quantity: number }>(
  wanted: readonly W[],
  onTicket: readonly { categoryId: string | null }[],
): (W & { left: number })[] {
  const free = [...onTicket];
  return wanted.flatMap((want) => {
    let left = want.quantity;
    for (let i = free.length - 1; i >= 0 && left > 0; i--) {
      const id = free[i]!.categoryId;
      if (id && want.categoryIds.includes(id)) {
        free.splice(i, 1);
        left--;
      }
    }
    return left > 0 ? [{ ...want, left }] : [];
  });
}
