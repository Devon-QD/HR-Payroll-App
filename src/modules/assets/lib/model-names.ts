import { normalizeModel } from "@/src/modules/inventory/lib/fits";

/**
 * One spelling per make and model. Typing a name again ("hp  laserjet m404",
 * "HP LaserJet M4O4") must not quietly start a second model on the register,
 * so new entries are matched against the names already in use:
 *
 * - same: equal once case, spacing and punctuation are ignored (the rule
 *   "Same model" and toner fits already use). The register's spelling is kept.
 * - close: one or two letters apart, or a 0/O or 1/I/l mix-up. Offered as
 *   "Did you mean …?"; the person decides.
 * - new: nothing like it yet.
 *
 * Client-safe (no Prisma import).
 */

export type KnownName = {
  name: string;
  /** Assets on the register with this name, every spelling of it counted. */
  count: number;
  /** For models: the make they belong to, when one is recorded. */
  manufacturer?: string | null;
};

export type NameMatch =
  | { kind: "empty" }
  | { kind: "same"; name: string; count: number; exact: boolean }
  | { kind: "close"; candidates: KnownName[] }
  | { kind: "new" };

/** Trimmed, with runs of spaces made one; null when nothing is left. */
export function tidyName(value: string | null | undefined): string | null {
  const tidy = (value ?? "").replace(/\s+/g, " ").trim();
  return tidy === "" ? null : tidy;
}

/**
 * A model's key: case, spacing and punctuation ignored, and the make left
 * off the front when it was typed into the model too ("HP LaserJet M404"
 * under make HP is "laserjet m404").
 */
export function modelKey(value: string | null | undefined, manufacturer?: string | null): string {
  const key = normalizeModel(value);
  const maker = normalizeModel(manufacturer);
  return maker && key.startsWith(`${maker} `) ? key.slice(maker.length + 1) : key;
}

/** Spaces gone and look-alike characters folded, for "close" matches. */
export function lookAlikeKey(key: string): string {
  return key.replace(/ /g, "").replace(/o/g, "0").replace(/[il]/g, "1");
}

/** Edit distance, giving up (returning max + 1) once it passes max. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

/** How many letters may differ for a "close" match: none for very short names. */
function allowedSlips(key: string): number {
  if (key.length < 4) return 0;
  return key.length < 8 ? 1 : 2;
}

/**
 * Folds every spelling of a name into one entry, keeping the spelling used
 * most (the first one seen on a tie) and adding the counts together.
 */
export function mergeSpellings(rows: { name: string | null; count: number; manufacturer?: string | null }[]): KnownName[] {
  const groups = new Map<string, { spellings: Map<string, number>; count: number; makers: Map<string, number> }>();
  for (const row of rows) {
    const name = tidyName(row.name);
    if (!name) continue;
    const maker = tidyName(row.manufacturer);
    // A model is one model per make: "Dell 7090" and "HP 7090" stay apart.
    const key = `${normalizeModel(maker)}|${modelKey(name, maker)}`;
    const group = groups.get(key) ?? { spellings: new Map(), count: 0, makers: new Map() };
    group.spellings.set(name, (group.spellings.get(name) ?? 0) + row.count);
    if (maker) group.makers.set(maker, (group.makers.get(maker) ?? 0) + row.count);
    group.count += row.count;
    groups.set(key, group);
  }
  const most = (m: Map<string, number>) => [...m.entries()].reduce<[string, number] | null>((best, e) => (!best || e[1] > best[1] ? e : best), null)?.[0] ?? null;
  return [...groups.values()]
    .map((g) => ({ name: most(g.spellings)!, count: g.count, manufacturer: most(g.makers) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Matches a typed name against the known ones. For models, pass the make
 * typed beside it: models of another make are left out, and a model with no
 * make recorded matches any make (as "Same model" does).
 */
export function matchName(input: string | null | undefined, known: KnownName[], manufacturer?: string | null): NameMatch {
  const typed = tidyName(input);
  if (!typed) return { kind: "empty" };
  const maker = normalizeModel(manufacturer);
  const pool = known.filter((k) => {
    if (manufacturer === undefined) return true;
    const theirs = normalizeModel(k.manufacturer);
    return !maker || !theirs || theirs === maker;
  });
  // Each known model is keyed with its own make, the typed one with the make typed beside it.
  const keyOf = (k: KnownName) => modelKey(k.name, k.manufacturer ?? manufacturer);
  const key = modelKey(typed, manufacturer);
  const same = pool.filter((k) => keyOf(k) === key);
  if (same.length > 0) {
    const best = same.reduce((a, b) => (b.count > a.count ? b : a));
    return { kind: "same", name: best.name, count: same.reduce((n, k) => n + k.count, 0), exact: best.name === typed };
  }
  const look = lookAlikeKey(key);
  const slips = allowedSlips(look);
  const close = pool
    .map((k) => {
      const theirs = lookAlikeKey(keyOf(k));
      const distance = theirs === look ? 0 : slips === 0 ? slips + 1 : editDistance(look, theirs, slips);
      return { k, distance };
    })
    .filter((c) => c.distance <= slips)
    .sort((a, b) => a.distance - b.distance || b.k.count - a.k.count)
    .slice(0, 3)
    .map((c) => c.k);
  return close.length > 0 ? { kind: "close", candidates: close } : { kind: "new" };
}

/**
 * The spelling to save: the register's when it is the same name, otherwise
 * the typed one tidied. "Close" names are saved as typed: the person was
 * shown the suggestion and kept their own.
 */
export function canonicalName(input: string | null | undefined, known: KnownName[], manufacturer?: string | null): string | null {
  const match = matchName(input, known, manufacturer);
  return match.kind === "same" ? match.name : tidyName(input);
}
