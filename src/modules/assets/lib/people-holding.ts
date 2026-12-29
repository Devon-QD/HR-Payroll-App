/** Who has what: equipment put under the person who has it. Pure, client-safe. */

export type HeldAsset = { id: string; name: string; number: string; overdue: boolean; person: { id: string; name: string; department: string | null; board: boolean } };
export type PersonHolding = { id: string; name: string; department: string | null; board: boolean; items: { id: string; name: string; number: string }[]; overdue: number };

/** By name; each person's equipment by name. */
export function peopleHolding(assets: readonly HeldAsset[]): PersonHolding[] {
  const people = new Map<string, PersonHolding>();
  for (const { person, id, name, number, overdue } of assets) {
    const row = people.get(person.id) ?? { ...person, items: [], overdue: 0 };
    row.items.push({ id, name, number });
    if (overdue) row.overdue += 1;
    people.set(person.id, row);
  }
  for (const row of people.values()) row.items.sort((a, b) => a.name.localeCompare(b.name) || a.number.localeCompare(b.number));
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Every word typed is in the name, department, or something they have. */
export function findPeople(rows: readonly PersonHolding[], query: string): PersonHolding[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const text = [row.name, row.department, ...row.items.flatMap((item) => [item.name, item.number])].filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** "Dell Latitude 5440, HP 230 and 3 more". */
export function itemsLine(items: readonly { name: string }[], shown = 3): string {
  const names = items.slice(0, shown).map((item) => item.name);
  return items.length > shown ? `${names.join(", ")} and ${items.length - shown} more` : names.join(", ");
}
