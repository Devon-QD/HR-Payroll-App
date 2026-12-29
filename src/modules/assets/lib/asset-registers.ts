/**
 * Asset registers: each management group (ICT, Furniture…) shown as its own
 * list, and the three levels of access given to it. Client-safe and pure.
 */
import type { AssetAction } from "@/src/modules/assets/authz/asset-actions";
import type { AssetTypeValue } from "@/src/modules/assets/lib/asset-enums";

export type RegisterLevel = "VIEW" | "REPAIR" | "MANAGE";

/** From least to most. */
export const REGISTER_LEVELS = ["VIEW", "REPAIR", "MANAGE"] as const satisfies readonly RegisterLevel[];

export const REGISTER_LEVEL_LABELS: Record<RegisterLevel, string> = { VIEW: "View only", REPAIR: "Repairs only", MANAGE: "Manage" };

export const REGISTER_LEVEL_HELP: Record<RegisterLevel, string> = {
  VIEW: "See the list and each asset, and the stock this register looks after, without what it cost. Cannot change anything.",
  REPAIR: "Everything View only sees. Also send an asset for repair, record it back, and record servicing. Cannot see or enter what it cost, give anything out, or change anything else.",
  MANAGE: "Add, edit, give out, take back, repair and retire assets in this register only. Also do every job on the stock it looks after: receive, issue, move, correct, count and set when to reorder. Someone else approves new assets and full counts.",
};

/** Cost is left out of VIEW on purpose (owner decision, 28 Dec 2026). */
export const REGISTER_LEVEL_ACTIONS: Record<RegisterLevel, readonly AssetAction[]> = {
  VIEW: ["view", "export"],
  REPAIR: ["view", "export", "maintain"],
  // Whoever may edit may also repair. Kept as it was: access already given is recognised by exactly these.
  MANAGE: [
    "view",
    "view_cost",
    "register",
    "edit",
    "edit_financial",
    "assign",
    "transfer",
    "approve_disposal",
    "export",
    "manage_documents",
  ],
};

export function isRegisterLevel(value: unknown): value is RegisterLevel {
  return (REGISTER_LEVELS as readonly unknown[]).includes(value);
}

/** The level a set of actions is exactly, or null for a hand-made mix. */
export function registerLevelOf(actions: readonly string[]): RegisterLevel | null {
  const have = new Set(actions);
  for (const level of REGISTER_LEVELS) {
    const want = REGISTER_LEVEL_ACTIONS[level];
    if (have.size === want.length && want.every((action) => have.has(action))) return level;
  }
  return null;
}

export type RegisterGrantFacts = {
  actions: readonly string[];
  organisationWide: boolean;
  categoryCodes: readonly string[];
  locationIds: readonly string[];
  managementGroupIds: readonly string[];
  departmentIds: readonly string[];
  effectiveUntil: Date | string | null;
  delegatedFromGrantId: string | null;
  subjectKind: "user" | "role" | "group" | "department";
};

/**
 * The register this grant is about, when it is one the register panel can
 * show and change: one whole register, one of the three levels, a person or a
 * department, no end date. Anything else is listed under Other access.
 */
export function simpleRegisterGrant(grant: RegisterGrantFacts): { groupId: string; level: RegisterLevel } | null {
  const level = registerLevelOf(grant.actions);
  if (
    !level ||
    grant.organisationWide ||
    grant.managementGroupIds.length !== 1 ||
    grant.categoryCodes.length + grant.locationIds.length + grant.departmentIds.length > 0 ||
    grant.effectiveUntil !== null ||
    grant.delegatedFromGrantId !== null ||
    (grant.subjectKind !== "user" && grant.subjectKind !== "department")
  ) {
    return null;
  }
  return { groupId: grant.managementGroupIds[0], level };
}

export type RegisterAccessEntry = { kind: "department" | "user"; id: string; level: RegisterLevel };

/** Reads the panel's saved rows; null when anything is not as expected. */
export function parseRegisterEntries(raw: string): RegisterAccessEntry[] | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length > 500) return null;
  const out: RegisterAccessEntry[] = [];
  const seen = new Set<string>();
  for (const item of value as Array<Record<string, unknown> | null>) {
    if (!item || (item.kind !== "department" && item.kind !== "user") || typeof item.id !== "string" || !item.id || !isRegisterLevel(item.level)) {
      return null;
    }
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) return null;
    seen.add(key);
    out.push({ kind: item.kind, id: item.id, level: item.level });
  }
  return out;
}

/** Nothing belongs to the register: no kind of asset and no kind of stock, so giving it opens nothing. */
export const registerIsEmpty = (register: { categories: number; stockKinds: number }) => register.categories === 0 && register.stockKinds === 0;

/** Their role already lets them do all this level opens, on assets and on stock. */
export const alreadyCovered = (role: RegisterLevel | undefined, wanted: RegisterLevel) => role === "MANAGE" || (role === "VIEW" && wanted === "VIEW");

/** What to end and what to give so the register ends up as chosen; unchanged rows are left alone. */
export function planRegisterAccess(
  current: ReadonlyArray<RegisterAccessEntry & { grantId: string }>,
  wanted: readonly RegisterAccessEntry[],
): { revoke: string[]; give: RegisterAccessEntry[] } {
  const key = (e: RegisterAccessEntry) => `${e.kind}:${e.id}:${e.level}`;
  const want = new Set(wanted.map(key));
  const kept = new Set<string>();
  const revoke: string[] = [];
  for (const row of current) {
    // A repeat of the same access is ended too: one row says it.
    if (want.has(key(row)) && !kept.has(key(row))) kept.add(key(row));
    else revoke.push(row.grantId);
  }
  return { revoke, give: wanted.filter((entry) => !kept.has(key(entry))) };
}

/** What the register's own column shows: condition for furniture, the next service for things that are serviced. */
export type RegisterLead = "warranty" | "condition" | "nextService";

export function registerLead(code: string | null): RegisterLead {
  if (code === "FURNITURE") return "condition";
  if (code === "FLEET" || code === "FACILITIES" || code === "HSE") return "nextService";
  return "warranty";
}

const TYPE_BY_CATEGORY_CODE: Readonly<Record<string, AssetTypeValue>> = {
  LAPTOPS: "LAPTOP",
  DESKTOPS: "DESKTOP",
  MONITORS: "MONITOR",
  DOCKING_STATIONS: "DOCK",
  MOBILE_PHONES: "PHONE",
  TABLETS: "TABLET",
  PRINTERS: "PRINTER",
  COPIERS: "PRINTER",
};

/** The type a new asset in this category starts with: a chair is not a laptop. */
export function suggestedAssetType(categoryCode: string): AssetTypeValue {
  return TYPE_BY_CATEGORY_CODE[categoryCode] ?? "OTHER";
}
