import { normalizeModel } from "@/src/modules/inventory/lib/fits";
import { editDistance, lookAlikeKey, modelKey, tidyName } from "@/src/modules/assets/lib/model-names";

/**
 * Model names tidy-up: makes and models on the register that are, or look
 * like, one name written more than one way. Nothing changes until someone
 * picks the spelling to keep. Client-safe (no Prisma import).
 *
 * - same: equal once case, spacing and punctuation are ignored (and, for a
 *   model, the make typed into it). Certainly one name.
 * - close: a letter or two apart, or 0/O, 1/I/l. Perhaps one name: "M404"
 *   and "M405" are two printers, so these can be kept apart for good.
 */

export type NameRow = { manufacturer: string | null; modelName: string | null; count: number };

export type Spelling = {
  /** Exactly as stored, so the update finds it. */
  value: string;
  count: number;
};

export type NameGroup = {
  kind: "same" | "close";
  field: "manufacturer" | "modelName";
  /** Stable id: the field and its spellings, sorted. Used to keep a group apart. */
  signature: string;
  /** Most used first. */
  spellings: Spelling[];
  /** For models: the make's stored spellings these models sit under (null = no make). */
  makes: (string | null)[];
  /** For models: the make to show. */
  makeLabel: string | null;
  total: number;
};

function slips(key: string): number {
  if (key.length < 4) return 0;
  return key.length < 8 ? 1 : 2;
}

function closeKeys(a: string, b: string): boolean {
  const la = lookAlikeKey(a);
  const lb = lookAlikeKey(b);
  if (la === lb) return true;
  const allowed = Math.min(slips(la), slips(lb));
  return allowed > 0 && editDistance(la, lb, allowed) <= allowed;
}

export function groupSignature(field: NameGroup["field"], makes: (string | null)[], values: string[]): string {
  const makePart = field === "modelName" ? `${[...new Set(makes.map((m) => normalizeModel(m)))].sort().join(",")}:` : "";
  return `${field}|${makePart}${[...values].sort().join("\u001f")}`;
}

/**
 * Clusters names: each name is one stored spelling with its count and its
 * key. Two names join when their keys are equal (same) or close; a cluster
 * with any close link is "close".
 */
function cluster(names: { value: string; key: string; count: number }[]): { members: typeof names; close: boolean }[] {
  const parent = names.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const closeLink = new Set<number>();
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const same = names[i].key === names[j].key;
      if (!same && !closeKeys(names[i].key, names[j].key)) continue;
      const a = find(i);
      const b = find(j);
      if (a !== b) parent[a] = b;
      if (!same) closeLink.add(i).add(j);
    }
  }
  const groups = new Map<number, { members: typeof names; close: boolean }>();
  names.forEach((name, i) => {
    const root = find(i);
    const group = groups.get(root) ?? { members: [], close: false };
    group.members.push(name);
    if (closeLink.has(i)) group.close = true;
    groups.set(root, group);
  });
  return [...groups.values()].filter((g) => g.members.length > 1);
}

function toGroup(
  field: NameGroup["field"],
  members: { value: string; count: number }[],
  close: boolean,
  makes: (string | null)[],
  makeLabel: string | null,
): NameGroup {
  const spellings = [...members].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).map(({ value, count }) => ({ value, count }));
  return {
    kind: close ? "close" : "same",
    field,
    signature: groupSignature(field, makes, spellings.map((s) => s.value)),
    spellings,
    makes,
    makeLabel,
    total: spellings.reduce((n, s) => n + s.count, 0),
  };
}

/**
 * Every make, and every model within a make, written more than one way.
 * Groups someone has kept apart are left out. "Same" groups come first.
 */
export function findNameGroups(rows: NameRow[], keptApart: ReadonlySet<string> = new Set()): { makes: NameGroup[]; models: NameGroup[] } {
  const makeCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.manufacturer !== null && tidyName(row.manufacturer)) makeCounts.set(row.manufacturer, (makeCounts.get(row.manufacturer) ?? 0) + row.count);
  }
  const makes = cluster([...makeCounts].map(([value, count]) => ({ value, count, key: normalizeModel(value) }))).map((g) =>
    toGroup("manufacturer", g.members, g.close, [], null),
  );

  // Models are grouped under their make (its spellings taken together); a
  // model with no make stays with the others that have none.
  const byMake = new Map<string, { makes: Map<string | null, number>; models: Map<string, number> }>();
  for (const row of rows) {
    if (row.modelName === null || !tidyName(row.modelName)) continue;
    const makeKey = normalizeModel(row.manufacturer);
    const bucket = byMake.get(makeKey) ?? { makes: new Map(), models: new Map() };
    bucket.makes.set(row.manufacturer, (bucket.makes.get(row.manufacturer) ?? 0) + row.count);
    bucket.models.set(row.modelName, (bucket.models.get(row.modelName) ?? 0) + row.count);
    byMake.set(makeKey, bucket);
  }
  const models: NameGroup[] = [];
  for (const [makeKey, bucket] of byMake) {
    const makeLabel = [...bucket.makes].filter(([m]) => m !== null).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const names = [...bucket.models].map(([value, count]) => ({ value, count, key: modelKey(value, makeKey ? makeLabel : null) }));
    for (const g of cluster(names)) models.push(toGroup("modelName", g.members, g.close, [...bucket.makes.keys()], makeLabel));
  }

  const order = (a: NameGroup, b: NameGroup) => (a.kind === b.kind ? b.total - a.total : a.kind === "same" ? -1 : 1);
  const open = (g: NameGroup) => !keptApart.has(g.signature);
  return { makes: makes.filter(open).sort(order), models: models.filter(open).sort(order) };
}
