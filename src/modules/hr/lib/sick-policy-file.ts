/**
 * Sick leave policies as a file (extended sick leave, step 8b). One format
 * for export, import and the starting templates: pay classes, document kinds
 * and named scopes travel by name, never by id, so a file moves between
 * organisations. Pure and client-safe.
 */

import {
  SICK_POLICY_LIMITS,
  SICK_POLICY_SCOPE_KINDS,
  type SickPolicyCounting,
  type SickPolicyModel,
  type SickPolicyScope,
  type SickPolicyScopeKind,
  type SickPolicyStageDraft,
  type SickPolicyVersionDraft,
  type SickStageDayBasis,
  type SickStageUnit,
} from "@/src/modules/hr/lib/sick-policy";

export const SICK_POLICY_FILE_FORMAT = "turhc-sick-leave-policy";
export const SICK_POLICY_FILE_VERSION = 1;
/** Largest file accepted for import, in characters. */
export const SICK_POLICY_FILE_MAX_CHARS = 200_000;

/** Scope kinds whose value is an id in the database, written as a name in the file. */
const NAMED_SCOPE_KINDS: readonly SickPolicyScopeKind[] = ["DEPARTMENT", "JOB_CLASSIFICATION", "LOCATION", "COLLECTIVE_AGREEMENT"];

export type SickPolicyFilePayClass = {
  name: string;
  colour: string | null;
  payPercent: number;
  nisSupported: boolean;
  topUpToPercent: number | null;
  countsAsService: boolean;
};

export type SickPolicyFileDocumentKind = { name: string; description: string | null };

export type SickPolicyFileStage = {
  name: string | null;
  /** Null: not filled in yet (templates). */
  length: number | null;
  unit: SickStageUnit;
  dayBasis: SickStageDayBasis;
  payClass: string;
  decisionNeeded: boolean;
  reviewEveryDays: number | null;
  documentKinds: string[];
};

export type SickPolicyFile = {
  format: typeof SICK_POLICY_FILE_FORMAT;
  formatVersion: number;
  exportedAt: string | null;
  policy: { name: string; description: string | null };
  version: {
    rank: number;
    model: SickPolicyModel;
    counting: SickPolicyCounting;
    windowMonths: number | null;
    minimumServiceMonths: number | null;
    maxPeriodDays: number | null;
    allowedPayClasses: string[];
    officerMayChange: boolean;
    allowsExceptions: boolean;
    /** Employment and contract types by their value; the rest by name. */
    scopes: SickPolicyScope[];
    stages: SickPolicyFileStage[];
  };
  payClasses: SickPolicyFilePayClass[];
  documentKinds: SickPolicyFileDocumentKind[];
};

type Named = { id: string; name: string };

export type SickPolicyFileLookups = {
  payClasses: (Named & Omit<SickPolicyFilePayClass, "name">)[];
  documentKinds: (Named & { description: string | null })[];
  departments: Named[];
  jobClassifications: Named[];
  locations: Named[];
  agreements: Named[];
};

function lookupFor(kind: SickPolicyScopeKind, lookups: Pick<SickPolicyFileLookups, "departments" | "jobClassifications" | "locations" | "agreements">): Named[] {
  switch (kind) {
    case "DEPARTMENT":
      return lookups.departments;
    case "JOB_CLASSIFICATION":
      return lookups.jobClassifications;
    case "LOCATION":
      return lookups.locations;
    case "COLLECTIVE_AGREEMENT":
      return lookups.agreements;
    default:
      return [];
  }
}

const key = (name: string) => name.trim().toLowerCase();

/** One version as a file: ids turned into names; only the pay classes and document kinds it uses. */
export function buildSickPolicyFile(input: {
  policy: { name: string; description: string | null };
  version: SickPolicyVersionDraft;
  lookups: SickPolicyFileLookups;
  exportedAt: string;
}): SickPolicyFile {
  const { version, lookups } = input;
  const payClassById = new Map(lookups.payClasses.map((row) => [row.id, row]));
  const documentKindById = new Map(lookups.documentKinds.map((row) => [row.id, row]));
  const usedClasses = new Set<string>();
  const usedKinds = new Set<string>();
  const className = (id: string) => {
    const row = payClassById.get(id);
    if (row) usedClasses.add(id);
    return row?.name ?? null;
  };
  const kindName = (id: string) => {
    const row = documentKindById.get(id);
    if (row) usedKinds.add(id);
    return row?.name ?? null;
  };
  const stages: SickPolicyFileStage[] = version.stages.map((stage) => ({
    name: stage.name,
    length: Number.isFinite(stage.length) && stage.length > 0 ? stage.length : null,
    unit: stage.unit,
    dayBasis: stage.dayBasis,
    payClass: className(stage.payClassId) ?? "",
    decisionNeeded: stage.decisionNeeded,
    reviewEveryDays: stage.reviewEveryDays,
    documentKinds: stage.documentKindIds.map(kindName).filter((name): name is string => name != null),
  }));
  const scopes: SickPolicyScope[] = version.scopes.flatMap((scope) => {
    if (!NAMED_SCOPE_KINDS.includes(scope.kind)) return [scope];
    const row = lookupFor(scope.kind, lookups).find((item) => item.id === scope.value);
    return row ? [{ kind: scope.kind, value: row.name }] : [];
  });
  return {
    format: SICK_POLICY_FILE_FORMAT,
    formatVersion: SICK_POLICY_FILE_VERSION,
    exportedAt: input.exportedAt,
    policy: { name: input.policy.name, description: input.policy.description },
    version: {
      rank: version.rank,
      model: version.model,
      counting: version.counting,
      windowMonths: version.windowMonths,
      minimumServiceMonths: version.minimumServiceMonths,
      maxPeriodDays: version.maxPeriodDays,
      allowedPayClasses: version.allowedPayClassIds.map(className).filter((name): name is string => name != null),
      officerMayChange: version.officerMayChange,
      allowsExceptions: version.allowsExceptions,
      scopes,
      stages,
    },
    payClasses: [...usedClasses].map((id) => {
      const row = payClassById.get(id)!;
      return { name: row.name, colour: row.colour, payPercent: row.payPercent, nisSupported: row.nisSupported, topUpToPercent: row.topUpToPercent, countsAsService: row.countsAsService };
    }),
    documentKinds: [...usedKinds].map((id) => {
      const row = documentKindById.get(id)!;
      return { name: row.name, description: row.description };
    }),
  };
}

/** A file name for the download, e.g. "sick-leave-policy-civil-service-v2.json". */
export function sickPolicyFileName(policyName: string, version: number): string {
  const slug = policyName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "policy";
  return `sick-leave-policy-${slug}-v${version}.json`;
}

// ---------------------------------------------------------------------------
// Reading a file
// ---------------------------------------------------------------------------

type Raw = Record<string, unknown>;

function isObject(value: unknown): value is Raw {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

/** A whole number in range, null when absent; undefined when present but wrong. */
function whole(value: unknown, min: number, max: number): number | null | undefined {
  if (value == null || value === "") return null;
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

function percent(value: unknown): number | null | undefined {
  if (value == null || value === "") return null;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value * 100) / 100 : undefined;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined;
}

const MODELS = ["STRUCTURED", "DISCRETIONARY", "HYBRID"] as const;
const COUNTINGS = ["CONTINUOUS", "CUMULATIVE"] as const;
const UNITS = ["DAYS", "WEEKS", "MONTHS"] as const;
const BASES = ["WORKING", "CALENDAR"] as const;

export type ParsedSickPolicyFile = { ok: true; file: SickPolicyFile } | { ok: false; message: string };

/**
 * Check a file's text before anything is written. Refuses the whole file on
 * the first thing that is wrong, in plain words; an empty number is fine (it
 * is filled in on the draft before activating).
 */
export function parseSickPolicyFile(text: string): ParsedSickPolicyFile {
  const fail = (message: string): ParsedSickPolicyFile => ({ ok: false, message });
  if (text.length > SICK_POLICY_FILE_MAX_CHARS) return fail("The file is too large to be a sick leave policy.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail("The file isn't a sick leave policy file (it couldn't be read as JSON).");
  }
  if (!isObject(data) || data.format !== SICK_POLICY_FILE_FORMAT) return fail("The file isn't a sick leave policy file exported from this app.");
  if (typeof data.formatVersion !== "number" || data.formatVersion > SICK_POLICY_FILE_VERSION) {
    return fail("The file comes from a newer version of the app. Update this app first, then import it.");
  }
  if (!isObject(data.policy) || !isObject(data.version)) return fail("The file is missing the policy or its version.");
  const name = str(data.policy.name, 120);
  if (!name || name.length < 2) return fail("The policy in the file has no name.");
  const description = str(data.policy.description, 500);

  const payClasses: SickPolicyFilePayClass[] = [];
  for (const item of Array.isArray(data.payClasses) ? data.payClasses : []) {
    if (!isObject(item)) return fail("A pay class in the file can't be read.");
    const className = str(item.name, 60);
    const pay = percent(item.payPercent);
    const topUp = percent(item.topUpToPercent);
    if (!className || className.length < 2) return fail("A pay class in the file has no name.");
    if (pay == null) return fail(`Pay class "${className}": the pay percentage must be 0 to 100.`);
    if (topUp === undefined) return fail(`Pay class "${className}": the top-up must be 0 to 100, or empty.`);
    const nisSupported = item.nisSupported === true;
    if (topUp != null && !nisSupported) return fail(`Pay class "${className}": a top-up is only for NIS-supported days.`);
    const colour = typeof item.colour === "string" && /^#[0-9a-fA-F]{6}$/.test(item.colour) ? item.colour.toLowerCase() : null;
    if (payClasses.some((row) => key(row.name) === key(className))) return fail(`Pay class "${className}" is listed twice.`);
    payClasses.push({ name: className, colour, payPercent: pay, nisSupported, topUpToPercent: topUp, countsAsService: item.countsAsService !== false });
  }

  const documentKinds: SickPolicyFileDocumentKind[] = [];
  for (const item of Array.isArray(data.documentKinds) ? data.documentKinds : []) {
    if (!isObject(item)) return fail("A document kind in the file can't be read.");
    const kindName = str(item.name, 80);
    if (!kindName || kindName.length < 2) return fail("A document kind in the file has no name.");
    if (documentKinds.some((row) => key(row.name) === key(kindName))) continue;
    documentKinds.push({ name: kindName, description: str(item.description, 300) });
  }

  const v = data.version;
  const model = oneOf(v.model, MODELS);
  const counting = oneOf(v.counting, COUNTINGS);
  if (!model) return fail("The file's policy model isn't one this app knows.");
  if (!counting) return fail("The file's way of counting isn't one this app knows.");
  const rank = whole(v.rank, 0, SICK_POLICY_LIMITS.rank);
  const windowMonths = whole(v.windowMonths, 1, SICK_POLICY_LIMITS.windowMonths);
  const minimumServiceMonths = whole(v.minimumServiceMonths, 0, SICK_POLICY_LIMITS.serviceMonths);
  const maxPeriodDays = whole(v.maxPeriodDays, 1, SICK_POLICY_LIMITS.periodDays);
  if (rank === undefined) return fail(`The rank must be a whole number from 0 to ${SICK_POLICY_LIMITS.rank}.`);
  if (windowMonths === undefined) return fail(`The counting window must be 1 to ${SICK_POLICY_LIMITS.windowMonths} months, or empty.`);
  if (minimumServiceMonths === undefined) return fail("The minimum service must be whole months, or empty.");
  if (maxPeriodDays === undefined) return fail(`The longest period an officer may set must be 1 to ${SICK_POLICY_LIMITS.periodDays} days, or empty.`);

  const knownClass = (className: string) => payClasses.some((row) => key(row.name) === key(className));
  const allowedPayClasses = (Array.isArray(v.allowedPayClasses) ? v.allowedPayClasses : []).filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
  const missingAllowed = allowedPayClasses.find((className) => !knownClass(className));
  if (missingAllowed) return fail(`The file names the pay class "${missingAllowed}" but doesn't describe it.`);

  const scopes: SickPolicyScope[] = [];
  for (const item of Array.isArray(v.scopes) ? v.scopes : []) {
    if (!isObject(item)) return fail("A line of who the policy covers can't be read.");
    const kind = oneOf(item.kind, SICK_POLICY_SCOPE_KINDS);
    const value = str(item.value, 120);
    if (!kind || !value) return fail("A line of who the policy covers can't be read.");
    if (!scopes.some((scope) => scope.kind === kind && key(scope.value) === key(value))) scopes.push({ kind, value });
  }

  const rawStages = Array.isArray(v.stages) ? v.stages : [];
  if (rawStages.length > SICK_POLICY_LIMITS.stages) return fail(`The file has more than ${SICK_POLICY_LIMITS.stages} stages.`);
  const stages: SickPolicyFileStage[] = [];
  for (const [index, item] of rawStages.entries()) {
    const label = `Stage ${index + 1}`;
    if (!isObject(item)) return fail(`${label} can't be read.`);
    const unit = oneOf(item.unit, UNITS);
    const dayBasis = oneOf(item.dayBasis, BASES);
    if (!unit || !dayBasis) return fail(`${label}: its unit or day basis isn't one this app knows.`);
    let length: number | null = null;
    if (item.length != null && item.length !== "") {
      const value = item.length;
      if (typeof value !== "number" || !(value > 0) || value > SICK_POLICY_LIMITS.stageLength || Math.round(value * 2) !== value * 2) {
        return fail(`${label}: the length must be above 0 (whole or half units, at most ${SICK_POLICY_LIMITS.stageLength}), or empty.`);
      }
      length = value;
    }
    const reviewEveryDays = whole(item.reviewEveryDays, 1, SICK_POLICY_LIMITS.reviewDays);
    if (reviewEveryDays === undefined) return fail(`${label}: review every 1 to ${SICK_POLICY_LIMITS.reviewDays} days, or empty.`);
    const payClass = str(item.payClass, 60);
    if (!payClass) return fail(`${label} has no pay class.`);
    if (!knownClass(payClass)) return fail(`${label} names the pay class "${payClass}" but the file doesn't describe it.`);
    const kinds = (Array.isArray(item.documentKinds) ? item.documentKinds : []).filter((name): name is string => typeof name === "string" && name.trim().length > 0).map((name) => name.trim());
    const missingKind = kinds.find((kindName) => !documentKinds.some((row) => key(row.name) === key(kindName)));
    if (missingKind) return fail(`${label} names the document "${missingKind}" but the file doesn't describe it.`);
    stages.push({ name: str(item.name, 80), length, unit, dayBasis, payClass, decisionNeeded: item.decisionNeeded !== false, reviewEveryDays, documentKinds: kinds });
  }

  return {
    ok: true,
    file: {
      format: SICK_POLICY_FILE_FORMAT,
      formatVersion: SICK_POLICY_FILE_VERSION,
      exportedAt: typeof data.exportedAt === "string" ? data.exportedAt.slice(0, 40) : null,
      policy: { name, description },
      version: {
        rank: rank ?? 0,
        model,
        counting,
        windowMonths,
        minimumServiceMonths,
        maxPeriodDays,
        allowedPayClasses,
        officerMayChange: v.officerMayChange !== false,
        allowsExceptions: v.allowsExceptions !== false,
        scopes,
        stages,
      },
      payClasses,
      documentKinds,
    },
  };
}

// ---------------------------------------------------------------------------
// Matching a file to an organisation
// ---------------------------------------------------------------------------

/** Pay classes and document kinds the file describes that the organisation has no row of that name for. */
export function sickPolicyFileMissing(file: SickPolicyFile, lookups: Pick<SickPolicyFileLookups, "payClasses" | "documentKinds">) {
  const haveClass = new Set(lookups.payClasses.map((row) => key(row.name)));
  const haveKind = new Set(lookups.documentKinds.map((row) => key(row.name)));
  return {
    payClasses: file.payClasses.filter((row) => !haveClass.has(key(row.name))),
    documentKinds: file.documentKinds.filter((row) => !haveKind.has(key(row.name))),
  };
}

/**
 * The draft a file becomes, once every pay class and document kind it names
 * exists. Existing rows are used as they are, never changed; where one of the
 * same name pays differently, a note says so. Named scopes with no match are
 * left out with a note.
 */
export function sickPolicyFileToDraft(file: SickPolicyFile, lookups: SickPolicyFileLookups): { draft: SickPolicyVersionDraft; notes: string[] } {
  const notes: string[] = [];
  const classByName = new Map(lookups.payClasses.map((row) => [key(row.name), row]));
  const kindByName = new Map(lookups.documentKinds.map((row) => [key(row.name), row]));
  for (const wanted of file.payClasses) {
    const have = classByName.get(key(wanted.name));
    if (!have) continue;
    const differs =
      have.payPercent !== wanted.payPercent || have.nisSupported !== wanted.nisSupported || (have.topUpToPercent ?? null) !== (wanted.topUpToPercent ?? null);
    if (differs) notes.push(`Your pay class "${have.name}" pays ${have.payPercent}%, the file's ${wanted.payPercent}%${wanted.topUpToPercent != null ? ` topped up to ${wanted.topUpToPercent}%` : ""}; yours is used.`);
  }
  const classId = (name: string) => classByName.get(key(name))?.id ?? "";
  const scopes: SickPolicyScope[] = [];
  for (const scope of file.version.scopes) {
    if (!NAMED_SCOPE_KINDS.includes(scope.kind)) {
      scopes.push(scope);
      continue;
    }
    const row = lookupFor(scope.kind, lookups).find((item) => key(item.name) === key(scope.value));
    if (row) scopes.push({ kind: scope.kind, value: row.id });
    else notes.push(`No ${scope.kind.toLowerCase().replace(/_/g, " ")} called "${scope.value}" here, so it was left out of who it covers.`);
  }
  const stages: SickPolicyStageDraft[] = file.version.stages.map((stage) => ({
    name: stage.name,
    length: stage.length ?? Number.NaN,
    unit: stage.unit,
    dayBasis: stage.dayBasis,
    payClassId: classId(stage.payClass),
    decisionNeeded: stage.decisionNeeded,
    reviewEveryDays: stage.reviewEveryDays,
    documentKindIds: stage.documentKinds.map((name) => kindByName.get(key(name))?.id).filter((id): id is string => id != null),
  }));
  return {
    draft: {
      rank: file.version.rank,
      model: file.version.model,
      counting: file.version.counting,
      windowMonths: file.version.windowMonths,
      minimumServiceMonths: file.version.minimumServiceMonths,
      maxPeriodDays: file.version.maxPeriodDays,
      allowedPayClassIds: file.version.allowedPayClasses.map(classId).filter(Boolean),
      officerMayChange: file.version.officerMayChange,
      allowsExceptions: file.version.allowsExceptions,
      scopes,
      stages,
    },
    notes,
  };
}

/** The sections a draft from a template or file must each be ticked as reviewed. */
export const SICK_POLICY_REVIEW_SECTIONS = [
  { key: "reviewedRules", label: "How it works" },
  { key: "reviewedStages", label: "Stages" },
  { key: "reviewedCovers", label: "Who it covers" },
] as const;
