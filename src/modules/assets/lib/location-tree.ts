/**
 * Physical location tree (asset platform slice 1c). Pure and client-safe.
 *
 * Identity is the record id; the code is unique and never reused; the name
 * is a label that can change (with history). A location record is never
 * renamed to stand for a different physical place — a new building gets new
 * records (design §7.3).
 */

export const LOCATION_KINDS = ["SITE", "BUILDING", "FLOOR", "ZONE", "ROOM", "STORAGE", "AREA", "SHELF", "BIN"] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

export const LOCATION_KIND_LABELS: Record<LocationKind, string> = {
  SITE: "Site",
  BUILDING: "Building",
  FLOOR: "Floor",
  ZONE: "Zone / wing",
  ROOM: "Room / office",
  STORAGE: "Storage",
  AREA: "Workstation area",
  SHELF: "Shelf / cabinet",
  BIN: "Bin / drawer",
};

export function isLocationKind(value: string): value is LocationKind {
  return (LOCATION_KINDS as readonly string[]).includes(value);
}

export type LocationNode = {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  kind: string | null;
  status: string;
};

/** Lower case, punctuation and spacing folded, "rm"/"no." spelt out. */
export function normalizeLocationName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\brm\b/g, "room")
    .replace(/\b(no|number|num)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Room-like numbers in a name ("Room 301", "Suite 8A" → ["301"], ["8a"]). */
export function roomNumbers(value: string): string[] {
  return [...normalizeLocationName(value).matchAll(/\b(\d+[a-z]?)\b/g)].map((m) => m[1]);
}

/** Anything kept as a parent/child tree (locations, departments). */
export type TreeNode = { id: string; parentId: string | null; name: string };

function byId<T extends TreeNode>(nodes: readonly T[]) {
  return new Map(nodes.map((node) => [node.id, node]));
}

/** The node and its ancestors, root first. Stops on a loop. */
export function locationAncestry<T extends TreeNode>(id: string, nodes: readonly T[]): T[] {
  const index = byId(nodes);
  const chain: T[] = [];
  const seen = new Set<string>();
  let current = index.get(id);
  while (current && !seen.has(current.id)) {
    chain.unshift(current);
    seen.add(current.id);
    current = current.parentId ? index.get(current.parentId) : undefined;
  }
  return chain;
}

/** "HQ › Level 3 › Conference Room" — always shown, since names repeat per floor. */
export function locationPathLabel(id: string, nodes: readonly TreeNode[]): string {
  return locationAncestry(id, nodes)
    .map((node) => node.name)
    .join(" › ");
}

/** The location and everything below it. */
export function locationSubtree(id: string, nodes: readonly TreeNode[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node.id]);
  }
  const out = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (out.has(next)) continue;
    out.add(next);
    stack.push(...(children.get(next) ?? []));
  }
  return out;
}

export function locationWouldCreateCycle(
  id: string,
  parentId: string | null,
  nodes: readonly TreeNode[],
): boolean {
  if (!parentId) return false;
  return parentId === id || locationSubtree(id, nodes).has(parentId);
}

/** Depth-first tree order with depth, siblings by name. Orphans show at the top. */
export function locationTreeOrder<T extends TreeNode>(
  nodes: readonly T[],
): Array<T & { depth: number }> {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string | null, T[]>();
  for (const node of nodes) {
    const parent = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const out: Array<T & { depth: number }> = [];
  const seen = new Set<string>();
  const visit = (parentId: string | null, depth: number) => {
    for (const node of [...(children.get(parentId) ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push({ ...node, depth });
      visit(node.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

export type LocationAliasRow = { locationId: string; alias: string };
export type LocationNameRow = {
  locationId: string;
  name: string;
  effectiveFrom: Date | string;
  effectiveUntil: Date | string | null;
};

export type DuplicateCandidate = {
  id: string;
  path: string;
  reason: "same name" | "matches an alias" | "matches a former name" | "same room number";
};

/**
 * Possible duplicates of a new or renamed location among its future
 * siblings (same parent): same name, an alias or former name, or the same
 * room number. Retired records count too — re-creating one is the classic
 * duplicate.
 */
export function findDuplicateLocations(
  candidate: { name: string; parentId: string | null; excludeId?: string | null },
  nodes: readonly LocationNode[],
  aliases: readonly LocationAliasRow[] = [],
  formerNames: readonly LocationNameRow[] = [],
): DuplicateCandidate[] {
  const wanted = normalizeLocationName(candidate.name);
  const numbers = new Set(roomNumbers(candidate.name));
  const siblings = nodes.filter(
    (node) => node.parentId === candidate.parentId && node.id !== candidate.excludeId,
  );
  const out: DuplicateCandidate[] = [];
  for (const node of siblings) {
    const path = locationPathLabel(node.id, nodes);
    if (normalizeLocationName(node.name) === wanted) {
      out.push({ id: node.id, path, reason: "same name" });
    } else if (
      aliases.some((a) => a.locationId === node.id && normalizeLocationName(a.alias) === wanted)
    ) {
      out.push({ id: node.id, path, reason: "matches an alias" });
    } else if (
      formerNames.some((n) => n.locationId === node.id && normalizeLocationName(n.name) === wanted)
    ) {
      out.push({ id: node.id, path, reason: "matches a former name" });
    } else if (numbers.size > 0 && roomNumbers(node.name).some((n) => numbers.has(n))) {
      out.push({ id: node.id, path, reason: "same room number" });
    }
  }
  return out;
}

/**
 * The name in use on a date. History rows cover renames; before the first
 * recorded row the name is the earliest recorded one (or the current name
 * when it was never renamed).
 */
export function locationNameAsOf(
  currentName: string,
  history: readonly { name: string; effectiveFrom: Date | string; effectiveUntil: Date | string | null }[],
  date: Date,
): string {
  const at = date.getTime();
  const rows = [...history].sort(
    (a, b) => new Date(a.effectiveFrom).getTime() - new Date(b.effectiveFrom).getTime(),
  );
  const hit = rows.find(
    (row) =>
      new Date(row.effectiveFrom).getTime() <= at &&
      (row.effectiveUntil === null || new Date(row.effectiveUntil).getTime() > at),
  );
  if (hit) return hit.name;
  if (rows.length > 0 && at < new Date(rows[0].effectiveFrom).getTime()) return rows[0].name;
  return currentName;
}

/** Why `sourceId` cannot be merged into `targetId`, or null when it can. */
export function locationMergeBlocker(
  sourceId: string,
  targetId: string,
  nodes: readonly LocationNode[],
): string | null {
  if (sourceId === targetId) return "Choose a different location to keep.";
  const index = byId(nodes);
  const source = index.get(sourceId);
  const target = index.get(targetId);
  if (!source || !target) return "We couldn't find this location. It may have been deleted — refresh the page.";
  if (target.status !== "ACTIVE") return "The location to keep must be active.";
  if (source.status === "ARCHIVED") return "That location has already been merged or archived.";
  if (locationSubtree(sourceId, nodes).has(targetId)) {
    return "The location to keep is inside the one being merged. Move it out first.";
  }
  return null;
}

/** Follows merge redirects to the surviving record (stops on a loop). */
export function resolveLocationRedirect(
  id: string,
  redirects: ReadonlyMap<string, string>,
): string {
  const seen = new Set<string>();
  let current = id;
  while (redirects.has(current) && !seen.has(current)) {
    seen.add(current);
    current = redirects.get(current)!;
  }
  return current;
}
