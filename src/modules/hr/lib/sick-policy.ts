/**
 * Sick leave policies (extended sick leave, step 2): who a version covers,
 * which policy wins for a person, the checks before activating, and a worked
 * example of the stages. Pure and client-safe; nothing here touches pay.
 */

export type SickPolicyModel = "STRUCTURED" | "DISCRETIONARY" | "HYBRID";
export type SickPolicyCounting = "CONTINUOUS" | "CUMULATIVE";
export type SickPolicyScopeKind =
  | "EMPLOYMENT_TYPE"
  | "CONTRACT_TYPE"
  | "DEPARTMENT"
  | "JOB_CLASSIFICATION"
  | "LOCATION"
  | "COLLECTIVE_AGREEMENT";
export type SickStageUnit = "DAYS" | "WEEKS" | "MONTHS";
export type SickStageDayBasis = "WORKING" | "CALENDAR";

export const SICK_POLICY_MODEL_LABELS: Record<SickPolicyModel, string> = {
  STRUCTURED: "Stages: each stage sets the length and the pay",
  DISCRETIONARY: "Officer decides: an authorised officer sets each period",
  HYBRID: "Both: stages give the default, the officer may change it",
};

export const SICK_POLICY_COUNTING_LABELS: Record<SickPolicyCounting, string> = {
  CONTINUOUS: "One illness: the stages run through one continuing absence",
  CUMULATIVE: "Over a period: all extended sick leave in a rolling window counts together",
};

export const SICK_POLICY_SCOPE_KINDS: readonly SickPolicyScopeKind[] = [
  "EMPLOYMENT_TYPE",
  "CONTRACT_TYPE",
  "DEPARTMENT",
  "JOB_CLASSIFICATION",
  "LOCATION",
  "COLLECTIVE_AGREEMENT",
];

export const SICK_POLICY_SCOPE_LABELS: Record<SickPolicyScopeKind, string> = {
  EMPLOYMENT_TYPE: "Employment type",
  CONTRACT_TYPE: "Contract type",
  DEPARTMENT: "Department",
  JOB_CLASSIFICATION: "Job classification",
  LOCATION: "Location",
  COLLECTIVE_AGREEMENT: "Collective agreement",
};

export const SICK_STAGE_UNIT_LABELS: Record<SickStageUnit, string> = { DAYS: "days", WEEKS: "weeks", MONTHS: "months" };
export const SICK_STAGE_DAY_BASIS_LABELS: Record<SickStageDayBasis, string> = { WORKING: "working", CALENDAR: "calendar" };

export const SICK_POLICY_LIMITS = {
  stages: 12,
  stageLength: 999,
  windowMonths: 120,
  serviceMonths: 600,
  periodDays: 3660,
  reviewDays: 366,
  rank: 1000,
} as const;

/** "FIXED_TERM" → "Fixed term". */
export function enumLabel(value: string): string {
  const words = value.toLowerCase().split("_");
  return [words[0]!.charAt(0).toUpperCase() + words[0]!.slice(1), ...words.slice(1)].join(" ");
}

export type SickPolicyScope = { kind: SickPolicyScopeKind; value: string };

/** What a policy can be scoped by, for one person on one day. */
export type SickPolicyPerson = {
  employeeId: string;
  name: string;
  employmentType: string | null;
  contractType: string | null;
  departmentId: string | null;
  jobClassificationId: string | null;
  locationId: string | null;
  collectiveAgreementId: string | null;
};

const PERSON_FIELD: Record<SickPolicyScopeKind, keyof SickPolicyPerson> = {
  EMPLOYMENT_TYPE: "employmentType",
  CONTRACT_TYPE: "contractType",
  DEPARTMENT: "departmentId",
  JOB_CLASSIFICATION: "jobClassificationId",
  LOCATION: "locationId",
  COLLECTIVE_AGREEMENT: "collectiveAgreementId",
};

/** Within one kind any value matches; across kinds all must. No scopes: everyone. */
export function scopeCovers(scopes: readonly SickPolicyScope[], person: SickPolicyPerson): boolean {
  const byKind = new Map<SickPolicyScopeKind, Set<string>>();
  for (const scope of scopes) {
    const set = byKind.get(scope.kind) ?? new Set<string>();
    set.add(scope.value);
    byKind.set(scope.kind, set);
  }
  for (const [kind, values] of byKind) {
    const own = person[PERSON_FIELD[kind]];
    if (typeof own !== "string" || !values.has(own)) return false;
  }
  return true;
}

export type SickPolicyVersionForCover = {
  versionId: string;
  policyId: string;
  policyName: string;
  version: number;
  rank: number;
  /** yyyy-mm-dd */
  effectiveFrom: string;
  scopes: SickPolicyScope[];
};

/**
 * The version of each policy in force on a day: the activated version with
 * the latest start on or before it.
 */
export function versionsInForce<T extends SickPolicyVersionForCover>(versions: readonly T[], on: string): T[] {
  const best = new Map<string, T>();
  for (const version of versions) {
    if (version.effectiveFrom > on) continue;
    const current = best.get(version.policyId);
    if (!current || version.effectiveFrom > current.effectiveFrom || (version.effectiveFrom === current.effectiveFrom && version.version > current.version)) {
      best.set(version.policyId, version);
    }
  }
  return [...best.values()];
}

/** The policy that applies to a person on a day: highest rank among those covering them. */
export function resolveSickPolicy<T extends SickPolicyVersionForCover>(
  versions: readonly T[],
  person: SickPolicyPerson,
  on: string,
): T | null {
  const covering = versionsInForce(versions, on).filter((version) => scopeCovers(version.scopes, person));
  covering.sort((a, b) => b.rank - a.rank || a.policyName.localeCompare(b.policyName));
  return covering[0] ?? null;
}

/**
 * Activating `candidate` is refused while another policy of the same rank,
 * in force on any day the candidate is, covers someone it covers. Returns
 * the clashes: the other policy and the people both cover.
 */
export function sameRankOverlaps(
  candidate: SickPolicyVersionForCover,
  activated: readonly SickPolicyVersionForCover[],
  people: readonly SickPolicyPerson[],
): { policyName: string; version: number; people: string[] }[] {
  const mine = people.filter((person) => scopeCovers(candidate.scopes, person));
  if (mine.length === 0) return [];
  const others = activated.filter((version) => version.policyId !== candidate.policyId && version.rank === candidate.rank);
  // Others that are in force on the candidate's start or start later.
  const relevant = [
    ...versionsInForce(others, candidate.effectiveFrom),
    ...others.filter((version) => version.effectiveFrom > candidate.effectiveFrom),
  ];
  const clashes = new Map<string, { policyName: string; version: number; people: Set<string> }>();
  for (const other of relevant) {
    for (const person of mine) {
      if (!scopeCovers(other.scopes, person)) continue;
      const key = other.versionId;
      const entry = clashes.get(key) ?? { policyName: other.policyName, version: other.version, people: new Set<string>() };
      entry.people.add(person.name);
      clashes.set(key, entry);
    }
  }
  return [...clashes.values()].map((entry) => ({ policyName: entry.policyName, version: entry.version, people: [...entry.people].sort() }));
}

export type SickPolicyStageDraft = {
  name: string | null;
  length: number;
  unit: SickStageUnit;
  dayBasis: SickStageDayBasis;
  payClassId: string;
  decisionNeeded: boolean;
  reviewEveryDays: number | null;
  documentKindIds: string[];
};

export type SickPolicyVersionDraft = {
  rank: number;
  model: SickPolicyModel;
  counting: SickPolicyCounting;
  windowMonths: number | null;
  minimumServiceMonths: number | null;
  maxPeriodDays: number | null;
  allowedPayClassIds: string[];
  officerMayChange: boolean;
  allowsExceptions: boolean;
  scopes: SickPolicyScope[];
  stages: SickPolicyStageDraft[];
};

/**
 * Problems that stop a draft being activated, in plain words. Empty: ready.
 * `payClassIds` are the organisation's active pay classes.
 */
export function checkSickPolicyVersion(draft: SickPolicyVersionDraft, payClassIds: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const whole = (value: number | null, min: number, max: number) => value == null || (Number.isInteger(value) && value >= min && value <= max);
  if (!whole(draft.rank, 0, SICK_POLICY_LIMITS.rank)) problems.push(`Rank must be a whole number from 0 to ${SICK_POLICY_LIMITS.rank}.`);
  if (draft.counting === "CUMULATIVE" && (draft.windowMonths == null || !whole(draft.windowMonths, 1, SICK_POLICY_LIMITS.windowMonths))) {
    problems.push(`Counting over a period needs the window in months (1 to ${SICK_POLICY_LIMITS.windowMonths}).`);
  }
  if (!whole(draft.minimumServiceMonths, 0, SICK_POLICY_LIMITS.serviceMonths)) problems.push("Minimum service must be whole months.");
  if (draft.model !== "STRUCTURED") {
    if (!whole(draft.maxPeriodDays, 1, SICK_POLICY_LIMITS.periodDays)) problems.push(`The longest period an officer may set must be 1 to ${SICK_POLICY_LIMITS.periodDays} days, or blank.`);
    const unknown = draft.allowedPayClassIds.filter((id) => !payClassIds.has(id));
    if (unknown.length > 0) problems.push("One of the pay classes an officer may choose no longer exists or is switched off.");
  }
  if (draft.model !== "DISCRETIONARY") {
    if (draft.stages.length === 0) problems.push("Add at least one stage.");
    if (draft.stages.length > SICK_POLICY_LIMITS.stages) problems.push(`Use at most ${SICK_POLICY_LIMITS.stages} stages.`);
    draft.stages.forEach((stage, index) => {
      const label = stage.name?.trim() || `Stage ${index + 1}`;
      if (!(stage.length > 0) || stage.length > SICK_POLICY_LIMITS.stageLength || Math.round(stage.length * 2) !== stage.length * 2) {
        problems.push(`${label}: give a length above 0 (whole or half units, at most ${SICK_POLICY_LIMITS.stageLength}).`);
      }
      if (stage.unit !== "DAYS" && stage.dayBasis === "WORKING") {
        problems.push(`${label}: weeks and months are counted on the calendar; choose calendar days or give the length in days.`);
      }
      if (!payClassIds.has(stage.payClassId)) problems.push(`${label}: choose a pay class that is switched on.`);
      if (!whole(stage.reviewEveryDays, 1, SICK_POLICY_LIMITS.reviewDays)) problems.push(`${label}: review every 1 to ${SICK_POLICY_LIMITS.reviewDays} days, or leave it blank.`);
    });
  }
  const seen = new Set<string>();
  for (const scope of draft.scopes) {
    const key = `${scope.kind}:${scope.value}`;
    if (seen.has(key)) problems.push("A scope is listed twice.");
    seen.add(key);
  }
  return [...new Set(problems)];
}

/** One stage in plain words, e.g. "30 working days at Full pay, decision needed". */
export function describeSickStage(stage: SickPolicyStageDraft, payClassName: string): string {
  const unit = stage.unit === "DAYS" ? `${SICK_STAGE_DAY_BASIS_LABELS[stage.dayBasis]} days` : SICK_STAGE_UNIT_LABELS[stage.unit];
  const amount = stage.length === 1 && stage.unit !== "DAYS" ? `1 ${unit.replace(/s$/, "")}` : `${stage.length} ${stage.length === 1 ? unit.replace(/s$/, "") : unit}`;
  const parts = [`${amount} at ${payClassName}`];
  parts.push(stage.decisionNeeded ? "needs a decision" : "starts on its own");
  if (stage.reviewEveryDays) parts.push(`reviewed every ${stage.reviewEveryDays} days`);
  return parts.join(", ");
}

/**
 * The worked example shown before activating: how many extended days fall in
 * each stage for an absence of `extendedDays` past the ordinary entitlement.
 * Stages in weeks or months use 7 and 30 calendar days. Days past the last
 * stage are left over (the policy says nothing about them).
 */
export function exampleStageSplit(
  stages: readonly Pick<SickPolicyStageDraft, "length" | "unit">[],
  extendedDays: number,
): { stageIndex: number; days: number }[] & { leftOver?: number } {
  const perUnit: Record<SickStageUnit, number> = { DAYS: 1, WEEKS: 7, MONTHS: 30 };
  let left = Math.max(0, extendedDays);
  const out: { stageIndex: number; days: number }[] & { leftOver?: number } = [];
  stages.forEach((stage, stageIndex) => {
    if (left <= 0) return;
    const size = stage.length * perUnit[stage.unit];
    if (!(size > 0)) return; // not filled in yet (a template's empty length)
    const days = Math.min(left, size);
    out.push({ stageIndex, days });
    left -= days;
  });
  if (left > 0) out.leftOver = left;
  return out;
}

export type SickPolicyVersionState = "DRAFT" | "DISCARDED" | "SCHEDULED" | "IN_FORCE" | "SUPERSEDED";

export const SICK_POLICY_VERSION_STATE_LABELS: Record<SickPolicyVersionState, string> = {
  DRAFT: "Draft",
  DISCARDED: "Discarded",
  SCHEDULED: "Starts later",
  IN_FORCE: "In force",
  SUPERSEDED: "Replaced",
};

/** Where one version stands today, among its policy's versions. */
export function sickPolicyVersionState(
  version: { id: string; status: "DRAFT" | "ACTIVATED" | "DISCARDED"; effectiveFrom: string | null; version: number },
  all: readonly { id: string; status: "DRAFT" | "ACTIVATED" | "DISCARDED"; effectiveFrom: string | null; version: number }[],
  today: string,
): SickPolicyVersionState {
  if (version.status === "DRAFT") return "DRAFT";
  if (version.status === "DISCARDED") return "DISCARDED";
  if (!version.effectiveFrom || version.effectiveFrom > today) return "SCHEDULED";
  const activated = all.filter((other) => other.status === "ACTIVATED" && other.effectiveFrom != null) as { id: string; effectiveFrom: string; version: number }[];
  const current = versionsInForce(
    activated.map((other) => ({ ...other, versionId: other.id, policyId: "p", policyName: "", rank: 0, scopes: [] })),
    today,
  )[0];
  return current?.versionId === version.id ? "IN_FORCE" : "SUPERSEDED";
}
