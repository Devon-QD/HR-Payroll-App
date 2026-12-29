/**
 * What belongs to each register: kinds of equipment (each asset has its own
 * record) and kinds of supplies (counted by quantity). Client-safe and pure.
 */
import { STARTER_CATEGORIES } from "@/src/modules/assets/lib/asset-groups";
import { COUNT_EVERY, COUNT_KINDS, type CountKind } from "@/src/modules/assets/lib/count-due";
import type { IssueStyle } from "@/src/modules/inventory/lib/issue-style";

export type KindNode = { id: string; parentId: string | null; managementGroupId: string | null };

/** One kind as the page shows it, in tree order. */
export type RegisterKind = {
  id: string;
  parentId: string | null;
  name: string;
  /** The register it is in, its own or its parent's. */
  registerId: string | null;
  /** Assets, or stock items, of this kind alone. */
  count: number;
  /** Supplies only: how it is given out. */
  style?: IssueStyle;
};

function childrenOf<T extends { id: string; parentId: string | null }>(kinds: readonly T[]) {
  const out = new Map<string | null, T[]>();
  for (const kind of kinds) out.set(kind.parentId, [...(out.get(kind.parentId) ?? []), kind]);
  return out;
}

/** The kind and everything under it that is in the same register. */
export function branchInRegister<T extends { id: string; parentId: string | null; registerId: string | null }>(id: string, kinds: readonly T[]): T[] {
  const start = kinds.find((kind) => kind.id === id);
  if (!start) return [];
  const children = childrenOf(kinds);
  const out: T[] = [];
  const seen = new Set<string>();
  const walk = (kind: T) => {
    if (seen.has(kind.id) || kind.registerId !== start.registerId) return;
    seen.add(kind.id);
    out.push(kind);
    for (const child of children.get(kind.id) ?? []) walk(child);
  };
  walk(start);
  return out;
}

export type RegisterKindLine = RegisterKind & {
  /** Kinds under it that come with it. */
  inside: number;
  /** Assets or items of this kind and those kinds together. */
  total: number;
  /** Some kinds inside it are given out another way. */
  mixed: boolean;
};

/** The register's kinds, with the ones under a listed kind counted, not repeated. */
export function kindsOfRegister(registerId: string, kinds: readonly RegisterKind[]): RegisterKindLine[] {
  const byId = new Map(kinds.map((kind) => [kind.id, kind]));
  return kinds
    .filter((kind) => kind.registerId === registerId && (kind.parentId ? byId.get(kind.parentId)?.registerId : null) !== registerId)
    .map((kind) => {
      const branch = branchInRegister(kind.id, kinds);
      return { ...kind, inside: branch.length - 1, total: branch.reduce((sum, one) => sum + one.count, 0), mixed: branch.some((one) => one.style !== kind.style) };
    });
}

export type KindChange = { id: string; to: string | null };

/**
 * The rows to write so the kinds end up as chosen. Adding sets the kind;
 * the kinds under it follow unless they have a register of their own. Taking
 * off clears it and whatever under it was in this register too.
 */
export function planKinds(
  registerId: string,
  nodes: ReadonlyArray<KindNode & { registerId: string | null }>,
  add: readonly string[],
  remove: readonly string[],
): KindChange[] {
  const own = new Map(nodes.map((node) => [node.id, node.managementGroupId]));
  const out = new Map<string, string | null>();
  for (const id of remove) {
    for (const node of branchInRegister(id, nodes)) if (own.get(node.id) === registerId) out.set(node.id, null);
  }
  for (const id of add) {
    // Taken off with its parent but kept itself: it stays as it is.
    if (own.get(id) === registerId) out.delete(id);
    else out.set(id, registerId);
  }
  return [...out].map(([id, to]) => ({ id, to }));
}

/** Where the usual office kinds go, when they are in no register. */
const USUAL_REGISTER: Readonly<Record<string, string>> = {
  ...Object.fromEntries(STARTER_CATEGORIES.flatMap((kind) => (kind.groupCode ? [[kind.code, kind.groupCode]] : []))),
  // Looked after with the fridge and the shredder, not with the laptops.
  PROJECTORS: "FURNITURE",
  TVS_DISPLAYS: "FURNITURE",
};

/** Supplies every office has, which staff take as they need. */
export const SELF_SERVE_STARTERS = ["Paper", "Stationery"] as const;

export type RegisterSuggestion = {
  key: string;
  registerId: string;
  registerName: string;
  type: "equipment" | "supplies";
  names: string[];
  /** Kinds already there, to put in the register. */
  ids: string[];
  /** Supplies not there yet, to add. */
  missing: string[];
};

/** Only fills gaps: a kind already in a register is never suggested for another. */
export function registerSuggestions(input: {
  registers: ReadonlyArray<{ id: string; code: string; name: string }>;
  equipment: ReadonlyArray<{ id: string; code: string; name: string; registerId: string | null }>;
  /** Null when this person may not set up supplies. */
  supplies: ReadonlyArray<{ id: string; name: string; parentId: string | null; registerId: string | null; isActive: boolean }> | null;
}): RegisterSuggestion[] {
  const out: RegisterSuggestion[] = [];
  const stationery = input.registers.find((register) => /station[ae]r/i.test(`${register.code} ${register.name}`));
  if (stationery && input.supplies) {
    const names: string[] = [];
    const ids: string[] = [];
    const missing: string[] = [];
    for (const name of SELF_SERVE_STARTERS) {
      const have = input.supplies.find((kind) => !kind.parentId && kind.name.trim().toLowerCase() === name.toLowerCase());
      if (have && (have.registerId || !have.isActive)) continue;
      names.push(name);
      if (have) ids.push(have.id);
      else missing.push(name);
    }
    if (names.length) out.push({ key: `supplies:${stationery.id}`, registerId: stationery.id, registerName: stationery.name, type: "supplies", names, ids, missing });
  }
  for (const register of input.registers) {
    const kinds = input.equipment.filter((kind) => !kind.registerId && USUAL_REGISTER[kind.code] === register.code);
    if (kinds.length) {
      out.push({ key: `equipment:${register.id}`, registerId: register.id, registerName: register.name, type: "equipment", names: kinds.map((kind) => kind.name), ids: kinds.map((kind) => kind.id), missing: [] });
    }
  }
  return out;
}

export type RegisterKindsInput = {
  registerId: string;
  equipment: { add: string[]; remove: string[] };
  supplies: { add: string[]; remove: string[]; styles: Array<{ id: string; style: IssueStyle }> };
  /** The register each changed kind was in when the panel was opened. */
  seen: Record<string, string | null>;
  /** How often each is counted, in months; only what was changed. */
  every: Partial<Record<CountKind, number>>;
};

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 500 && value.every((id) => typeof id === "string" && id.length > 0 && id.length <= 40);

/** Reads what the panel sent; null when anything is not as expected. */
export function parseRegisterKinds(raw: unknown): RegisterKindsInput | null {
  if (typeof raw !== "string") return null;
  let value: Partial<RegisterKindsInput> | null;
  try {
    value = JSON.parse(raw) as Partial<RegisterKindsInput> | null;
  } catch {
    return null;
  }
  const { registerId, equipment, supplies, seen, every } = value ?? {};
  if (typeof registerId !== "string" || !registerId || !equipment || !supplies || !seen || typeof seen !== "object") return null;
  if (![equipment.add, equipment.remove, supplies.add, supplies.remove].every(isIds)) return null;
  if (!Array.isArray(supplies.styles) || supplies.styles.some((row) => !row || !isIds([row.id]) || (row.style !== "SELF_SERVE" && row.style !== "RECORDED"))) return null;
  if (Object.values(seen).some((register) => register !== null && typeof register !== "string")) return null;
  if (!every || typeof every !== "object" || Object.entries(every).some(([kind, months]) => !(COUNT_KINDS as readonly string[]).includes(kind) || !(COUNT_EVERY as readonly unknown[]).includes(months))) return null;
  return { registerId, equipment, supplies, seen, every };
}
