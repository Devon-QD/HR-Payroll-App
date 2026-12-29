/**
 * The quick Issue / Receive screen: one search box over items, machines,
 * people and departments, the exact machines an item goes into, and who an
 * issue is recorded for. Pure, so the screen and its tests share it.
 *
 * Nothing here is stored: an issue posts through the same movement action
 * as the full Issue stock form (machine, the person it is for, department).
 */

export type QuickItem = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  brand: string | null;
  model: string | null;
  colour: string | null;
  categoryPath: string;
  packs: { barcode: string | null }[];
};

export type QuickMachine = {
  id: string;
  assetNumber: string;
  model: string | null;
  manufacturer: string | null;
  categoryName: string | null;
  place: string | null;
  holder: string | null;
  departmentId: string | null;
  /** Stock items that go into this machine. */
  fits: string[];
};

export type QuickPerson = { id: string; label: string; departmentId: string | null };
export type QuickDepartment = { id: string; label: string };

export type QuickResults<I, M, P, D> = { items: I[]; machines: M[]; people: P[]; departments: D[] };

/** Every word typed must appear somewhere in the text ("hp 230 cyan"). */
function hasAll(haystack: (string | null | undefined)[], words: string[]): boolean {
  const text = haystack.filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function itemMatches(item: QuickItem, words: string[]): boolean {
  return hasAll([item.name, item.sku, item.barcode, item.brand, item.model, item.colour, item.categoryPath, ...item.packs.map((p) => p.barcode)], words);
}

export function machineMatches(machine: QuickMachine, words: string[]): boolean {
  return hasAll([machine.assetNumber, machine.model, machine.manufacturer, machine.categoryName, machine.place, machine.holder], words);
}

/**
 * What the search box finds. Items that go into a machine that matches also
 * count ("M454" finds its toners); with a machine chosen, items that fit it
 * come first.
 */
export function quickSearch<I extends QuickItem, M extends QuickMachine, P extends QuickPerson, D extends QuickDepartment>(
  query: string,
  data: { items: I[]; machines: M[]; people: P[]; departments: D[] },
  options: { chosenMachine?: M | null; limit?: number } = {},
): QuickResults<I, M, P, D> {
  const words = searchWords(query);
  const limit = options.limit ?? 12;
  if (words.length === 0) return { items: [], machines: [], people: [], departments: [] };
  const machines = data.machines.filter((m) => machineMatches(m, words));
  const viaMachine = new Set(machines.flatMap((m) => m.fits));
  const fitsChosen = new Set(options.chosenMachine?.fits ?? []);
  const items = data.items
    .filter((i) => itemMatches(i, words) || viaMachine.has(i.id))
    .sort((a, b) => Number(fitsChosen.has(b.id)) - Number(fitsChosen.has(a.id)) || a.name.localeCompare(b.name));
  return {
    items: items.slice(0, limit),
    machines: machines.slice(0, limit),
    people: data.people.filter((p) => hasAll([p.label], words)).slice(0, limit),
    departments: data.departments.filter((d) => hasAll([d.label], words)).slice(0, limit),
  };
}

/** Item id → the exact machines it goes into, by asset number. */
export function machinesByItem<M extends QuickMachine>(machines: M[]): Map<string, M[]> {
  const out = new Map<string, M[]>();
  for (const m of machines) {
    for (const id of m.fits) {
      const list = out.get(id) ?? [];
      list.push(m);
      out.set(id, list);
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.assetNumber.localeCompare(b.assetNumber));
  return out;
}

/**
 * The lines that go into a machine but don't fit the chosen one (a cyan for
 * the M454 on a ticket for the Kyocera), and whether a machine still has to
 * be chosen: an item that goes into machines needs the exact one.
 */
export function machineCheck(lineItemIds: string[], byItem: Map<string, QuickMachine[]>, chosen: QuickMachine | null) {
  const fitted = lineItemIds.filter((id) => (byItem.get(id)?.length ?? 0) > 0);
  const notFitting = chosen ? fitted.filter((id) => !chosen.fits.includes(id)) : [];
  return { needsMachine: !chosen && fitted.length > 0, notFitting };
}

export type QuickRecipient =
  | { recipientType: "ASSET"; recipientId: string; forEmployeeId: string | null; departmentId: string | null }
  | { recipientType: "EMPLOYEE"; recipientId: string; forEmployeeId: null; departmentId: string | null }
  | { recipientType: "DEPARTMENT"; recipientId: null; forEmployeeId: null; departmentId: string };

/**
 * Who the issue is recorded for: the machine (with the person it is for),
 * else the person, else the department on its own. Null until one is chosen.
 */
export function quickRecipient(choice: { machineId: string | null; personId: string | null; departmentId: string | null }): QuickRecipient | null {
  if (choice.machineId) return { recipientType: "ASSET", recipientId: choice.machineId, forEmployeeId: choice.personId, departmentId: choice.departmentId };
  if (choice.personId) return { recipientType: "EMPLOYEE", recipientId: choice.personId, forEmployeeId: null, departmentId: choice.departmentId };
  if (choice.departmentId) return { recipientType: "DEPARTMENT", recipientId: null, forEmployeeId: null, departmentId: choice.departmentId };
  return null;
}

/** "HP Colour LaserJet M454 · Front office · Finance" for a machine row. */
export function machineDetail(machine: QuickMachine, departmentName: string | null): string {
  return [machine.categoryName, machine.place, machine.holder, departmentName].filter(Boolean).join(" · ");
}

/** How often an item went to the same machine or person: how many times, first and last (YYYY-MM-DD). */
export type UsualUse = { itemId: string; targetId: string; times: number; first: string; last: string };

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/**
 * Needed much earlier than usual: given at least three times, usually two
 * weeks or more apart, and less than half that time since the last one.
 */
export function neededSoon(use: UsualUse | undefined, today: string): { days: number; usual: number } | null {
  if (!use || use.times < 3) return null;
  const usual = Math.round((dayNumber(use.last) - dayNumber(use.first)) / (use.times - 1));
  const days = dayNumber(today) - dayNumber(use.last);
  return usual >= 14 && days >= 0 && days < usual / 2 ? { days, usual } : null;
}

export const WHY_SO_SOON = ["Used a lot", "Faulty", "Lost or damaged", "Extra this time"] as const;

/** Equipment at the counter: on the shelf, or with someone. */
export type CounterAsset = {
  id: string;
  assetNumber: string;
  tag: string | null;
  serial: string | null;
  label: string;
  categoryId: string | null;
  categoryName: string | null;
  place: string | null;
  holderId: string | null;
  holder: string | null;
  /** Kept for someone who is joining. */
  keptForId: string | null;
  keptFor: string | null;
};

export function counterAssetMatches(asset: CounterAsset, words: string[]): boolean {
  return hasAll([asset.assetNumber, asset.tag, asset.serial, asset.label, asset.categoryName, asset.holder], words);
}

/** A scanned tag, asset number or serial number. */
export function counterAssetByCode<A extends CounterAsset>(assets: readonly A[], code: string): A | undefined {
  const q = code.trim().toLowerCase();
  return q ? assets.find((a) => [a.assetNumber, a.tag, a.serial].some((v) => v?.toLowerCase() === q)) : undefined;
}
