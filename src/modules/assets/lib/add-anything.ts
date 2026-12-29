/**
 * "What came in?": one search over equipment and supplies. What is picked
 * decides the rest, so nobody has to know which of the two it is. Pure, client-safe.
 */
import type { ListRow } from "@/src/lib/list-grid";
import type { IssueStyle } from "@/src/modules/inventory/lib/issue-style";

type Base = { key: string; id: string; name: string; /** The register it belongs to. */ register: string | null; registerId: string | null };

/** A kind of equipment, or a model already owned: each one gets its own record. */
export type EquipmentChoice = Base & { type: "equipment"; /** The kind as the list saver reads it. */ kind: string; make: string; model: string };
/** Something already kept in stock: added to what is on the shelf. */
export type ItemChoice = Base & {
  type: "item";
  sku: string;
  barcode: string | null;
  kind: string;
  style: IssueStyle;
  units: { id: string; name: string; plural: string; factor: number; whole: boolean }[];
  onHand: Record<string, number>;
  /** Price of one base unit last time, when this person sees costs. */
  lastPrice: number | null;
  supplierId: string | null;
  /** Batches or expiry dates are asked for on the full form. */
  needsMore: boolean;
};
/** A kind of supplies: a new item of that kind. */
export type SuppliesChoice = Base & { type: "supplies"; style: IssueStyle };
export type AddChoice = EquipmentChoice | ItemChoice | SuppliesChoice;

const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const stem = (word: string) => (word.length > 4 && word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

const wordsOf = (choice: AddChoice) =>
  plain([choice.name, choice.type === "supplies" ? "" : choice.kind, choice.type === "equipment" ? `${choice.make} ${choice.model}` : "", choice.type === "item" ? choice.sku : ""].join(" "))
    .split(" ")
    .map(stem);

const RANK: Record<AddChoice["type"], number> = { item: 0, equipment: 1, supplies: 2 };

/** Best first: an exact code, then names that start with what was typed, then the rest. */
export function searchAdd(choices: readonly AddChoice[], query: string, limit = 12): AddChoice[] {
  const code = query.trim().toLowerCase();
  const words = plain(query).split(" ").filter(Boolean).map(stem);
  if (words.length === 0) return [];
  return choices
    .flatMap((choice) => {
      if (choice.type === "item" && (choice.barcode?.toLowerCase() === code || choice.sku.toLowerCase() === code)) return [{ choice, score: -100 }];
      const have = wordsOf(choice);
      if (!words.every((word) => have.some((one) => one.startsWith(word)))) return [];
      const name = plain(choice.name).split(" ").map(stem);
      const inName = words.every((word) => name.some((one) => one.startsWith(word)));
      return [{ choice, score: (inName ? 0 : 10) + (name[0]?.startsWith(words[0]!) ? 0 : 1) + RANK[choice.type] * 0.1 }];
    })
    .sort((a, b) => a.score - b.score || a.choice.name.localeCompare(b.choice.name))
    .slice(0, limit)
    .map((row) => row.choice);
}

/** Serial numbers typed or scanned, one to a line (or parted by commas). */
export const readSerials = (text: string): string[] => text.split(/[\n,;\t]+/).map((one) => one.trim()).filter(Boolean);

export type EquipmentEntry = { make: string; model: string; quantity: string; serials: string; place: string; cost: string; supplier: string };

/**
 * The lines sent to the same saver as "Add a list": one line for the lot, or
 * one for each serial number. Ones without a number make up the rest.
 */
export function equipmentRows(choice: EquipmentChoice, entry: EquipmentEntry): { ok: true; rows: ListRow[]; count: number } | { ok: false; message: string } {
  const count = Number(entry.quantity);
  if (!Number.isInteger(count) || count < 1) return { ok: false, message: "Say how many came in, as a whole number." };
  const serials = readSerials(entry.serials);
  if (serials.length > count) return { ok: false, message: `You gave ${serials.length} serial numbers for ${count}. Check how many came in.` };
  const shared: ListRow = {
    kind: choice.kind,
    manufacturer: entry.make.trim(),
    modelName: entry.model.trim() || (entry.make.trim() ? "" : choice.name),
    purchaseCost: entry.cost.trim(),
    location: entry.place,
    supplierName: entry.supplier.trim(),
  };
  const rest = count - serials.length;
  return { ok: true, count, rows: [...serials.map((serialNumber) => ({ ...shared, serialNumber })), ...(rest > 0 ? [{ ...shared, quantity: String(rest) }] : [])] };
}

/** "18 reams there now, 38 after this". */
export function shelfAfter(item: ItemChoice, locationId: string, quantity: string, unitId: string): { now: number; after: number } | null {
  const unit = item.units.find((one) => one.id === unitId);
  const count = Number(quantity);
  if (!unit || !Number.isFinite(count) || count <= 0) return null;
  const now = item.onHand[locationId] ?? 0;
  return { now, after: Math.round((now + count * unit.factor) * 1000) / 1000 };
}
