/** What a person or a machine uses, item by item, most often first. Pure. */
type Unit = { name: string; plural: string | null };
export type UseLine = { itemId: string; name: string; unit: Unit; quantity: number; ticket: string; on: string };
export type ItemUse = { itemId: string; name: string; unit: Unit; quantity: number; times: number; /** Average days between them; null until there are two days to compare. */ everyDays: number | null; last: string };

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

export function usesByItem(lines: readonly UseLine[]): ItemUse[] {
  const items = new Map<string, { line: UseLine; quantity: number; tickets: Set<string>; days: Set<string> }>();
  for (const line of lines) {
    const item = items.get(line.itemId) ?? { line, quantity: 0, tickets: new Set<string>(), days: new Set<string>() };
    item.quantity += line.quantity;
    item.tickets.add(line.ticket);
    item.days.add(line.on);
    items.set(line.itemId, item);
  }
  return [...items.values()]
    .map(({ line, quantity, tickets, days }) => {
      const sorted = [...days].sort();
      const last = sorted.at(-1)!;
      return {
        itemId: line.itemId,
        name: line.name,
        unit: line.unit,
        quantity: Math.round(quantity * 1000) / 1000,
        times: tickets.size,
        everyDays: sorted.length > 1 ? Math.max(1, Math.round((day(last) - day(sorted[0])) / (sorted.length - 1))) : null,
        last,
      };
    })
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
}
