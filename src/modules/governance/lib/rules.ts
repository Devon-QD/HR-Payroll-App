/**
 * Relationship Resolver and Policy Resolver.
 *
 * Precedence, strongest first:
 *   1. mandatory rules — the broadest scope wins, so an exception cannot undo
 *      an organisation policy;
 *   2. the closest request type (leave.sick, then leave, then administrative);
 *   3. the closest scope: person, position, employment profile, classification,
 *      department (nearest first), location, organisation.
 * Two live rules with the same rank are a conflict. Nothing is picked.
 */
import { ADMINISTRATIVE, inDates, type ContextType, type OrgSnapshot, type Rule, type ScopeType } from "./model";

const MAX_DEPTH = 100;

/** A node and its parents, nearest first. Safe on a broken (circular) tree. */
export function ancestry(nodes: ReadonlyMap<string, { parentId: string | null }>, id: string | null | undefined): string[] {
  const out: string[] = [];
  let current = id ?? null;
  while (current && !out.includes(current) && out.length < MAX_DEPTH) {
    out.push(current);
    current = nodes.get(current)?.parentId ?? null;
  }
  return out;
}

/** A request type and the types it falls back to, nearest first. */
export function contextChain(contexts: ReadonlyMap<string, ContextType>, code: string): string[] {
  const out: string[] = [];
  let current: string | null = code;
  while (current && !out.includes(current) && out.length < MAX_DEPTH) {
    out.push(current);
    const type: ContextType | undefined = contexts.get(current);
    // An unknown dotted code still falls back by its own name.
    current = type ? type.parentCode : current.includes(".") ? current.slice(0, current.lastIndexOf(".")) : null;
  }
  return out;
}

export type SubjectScope = { scopes: { type: ScopeType; id: string | null }[] };

export function subjectScope(org: OrgSnapshot, employeeId: string | null, seatId?: string | null): SubjectScope {
  const employee = employeeId ? org.employees.get(employeeId) : undefined;
  const position = org.positions.get(seatId ?? employee?.positionId ?? "");
  const scopes: SubjectScope["scopes"] = [];
  if (employee) scopes.push({ type: "EMPLOYEE", id: employee.id });
  if (position) scopes.push({ type: "POSITION", id: position.id });
  // A request about a seat with nobody in it has no profile.
  if (employee?.profileId) scopes.push({ type: "PROFILE", id: employee.profileId });
  if (position?.classificationId) scopes.push({ type: "CLASSIFICATION", id: position.classificationId });
  const departmentId = seatId ? position?.departmentId : (employee?.departmentId ?? position?.departmentId);
  for (const id of ancestry(org.departments, departmentId)) scopes.push({ type: "DEPARTMENT", id });
  for (const id of ancestry(org.locations, position?.locationId)) scopes.push({ type: "LOCATION", id });
  scopes.push({ type: "ORGANIZATION", id: null });
  return { scopes };
}

export type RuleMatch = { rule: Rule; scopeRank: number; contextRank: number };
export type RuleResolution =
  | { status: "FOUND"; match: RuleMatch; /** Weaker rules it won over, best first. */ passed: RuleMatch[] }
  | { status: "CONFLICT"; matches: RuleMatch[] }
  | { status: "NONE" };

export function isLive(rule: Pick<Rule, "endedAt" | "effectiveFrom" | "effectiveTo">, at: Date): boolean {
  return rule.endedAt == null && inDates(at, rule.effectiveFrom, rule.effectiveTo);
}

/** Negative when a is stronger. Zero only for a true conflict. */
function compare(a: RuleMatch, b: RuleMatch): number {
  if (a.rule.isMandatory !== b.rule.isMandatory) return a.rule.isMandatory ? -1 : 1;
  if (a.rule.isMandatory) return b.scopeRank - a.scopeRank || a.contextRank - b.contextRank;
  return a.contextRank - b.contextRank || a.scopeRank - b.scopeRank;
}

export function resolveRule(
  org: Pick<OrgSnapshot, "rules" | "contexts">,
  input: { kind: Rule["kind"]; contextCode: string; scope: SubjectScope; at: Date },
): RuleResolution {
  const chain = contextChain(org.contexts, input.contextCode);
  const matches: RuleMatch[] = [];
  for (const rule of org.rules) {
    if (rule.kind !== input.kind || !isLive(rule, input.at)) continue;
    const contextRank = chain.indexOf(rule.contextCode);
    if (contextRank < 0) continue;
    const scopeRank = input.scope.scopes.findIndex((s) => s.type === rule.scopeType && s.id === rule.scopeId);
    if (scopeRank >= 0) matches.push({ rule, scopeRank, contextRank });
  }
  if (matches.length === 0) return { status: "NONE" };
  matches.sort(compare);
  const [best, ...rest] = matches;
  const tied = rest.filter((m) => compare(best!, m) === 0);
  // Two rules that say the same thing are harmless.
  const target = (r: Rule) => r.templateId ?? r.targetPositionId ?? r.targetUserId;
  if (tied.some((m) => target(m.rule) !== target(best!.rule))) return { status: "CONFLICT", matches: [best!, ...tied] };
  return { status: "FOUND", match: best!, passed: rest };
}

/** Every pair of live or future rules that could tie, for the Needs attention list. */
export function findRuleConflicts(rules: Rule[], at: Date): Rule[][] {
  const groups = new Map<string, Rule[]>();
  for (const rule of rules) {
    if (rule.endedAt || (rule.effectiveTo && rule.effectiveTo < at)) continue;
    const key = [rule.kind, rule.contextCode, rule.scopeType, rule.scopeId, rule.isMandatory].join("|");
    groups.set(key, [...(groups.get(key) ?? []), rule]);
  }
  const overlap = (a: Rule, b: Rule) =>
    (a.effectiveTo == null || b.effectiveFrom <= a.effectiveTo) && (b.effectiveTo == null || a.effectiveFrom <= b.effectiveTo);
  const target = (r: Rule) => r.templateId ?? r.targetPositionId ?? r.targetUserId;
  return [...groups.values()].filter((g) => g.some((a, i) => g.slice(i + 1).some((b) => target(a) !== target(b) && overlap(a, b))));
}

export type RelationshipOfficer =
  | { status: "FOUND"; positionId: string | null; userId: string | null; source: "RULE" | "PERSON_SETTING" | "PERSON_LINE" | "POSITION_LINE"; rule: Rule | null; inherited: boolean; why: string }
  | { status: "CONFLICT"; rules: Rule[]; why: string }
  | { status: "NONE"; why: string };

/** Who answers for this employee in this context, before availability is looked at. */
export function resolveRelationship(
  org: OrgSnapshot,
  input: { employeeId: string | null; positionId?: string | null; contextCode: string; at: Date },
): RelationshipOfficer {
  const scope = subjectScope(org, input.employeeId, input.positionId);
  const found = resolveRule(org, { kind: "RELATIONSHIP", contextCode: input.contextCode, scope, at: input.at });
  if (found.status === "CONFLICT") {
    return { status: "CONFLICT", rules: found.matches.map((m) => m.rule), why: "Two rules of the same strength name different officers. One of them has to be ended." };
  }
  const contexts = contextChain(org.contexts, input.contextCode);
  // Approver settings made before governance rules: stronger than a broader
  // rule, weaker than a rule made for this person or a mandatory one.
  const legacy = org.personOverrides.find(
    (o) => o.employeeId === input.employeeId && (o.workflowKey == null || contexts.includes(o.workflowKey)) && inDates(input.at, o.from, o.to),
  );
  const ruleIsStronger = found.status === "FOUND" && (found.match.rule.isMandatory || found.match.rule.scopeType === "EMPLOYEE");
  if (legacy && contexts.length > 1 && !ruleIsStronger) {
    return { status: "FOUND", positionId: null, userId: legacy.userId, source: "PERSON_SETTING", rule: null, inherited: false, why: "Set as this person's own approver." };
  }
  if (found.status === "FOUND") {
    const { rule } = found.match;
    const name = org.contexts.get(rule.contextCode)?.name ?? rule.contextCode;
    const own = rule.scopeType === "EMPLOYEE" && rule.contextCode === input.contextCode;
    return {
      status: "FOUND",
      positionId: rule.targetPositionId,
      userId: rule.targetUserId,
      source: "RULE",
      rule,
      inherited: !own,
      why: `${rule.isMandatory ? "Mandatory rule" : own ? "Exception" : "Rule"} for ${describeScope(org, rule.scopeType, rule.scopeId)} (${name}).`,
    };
  }
  if (!contexts.includes(ADMINISTRATIVE)) return { status: "NONE", why: "No rule names an officer for this relationship." };
  const employee = input.employeeId ? org.employees.get(input.employeeId) : undefined;
  if (employee?.reportsToPositionId && (!input.positionId || input.positionId === employee.positionId)) {
    return { status: "FOUND", positionId: employee.reportsToPositionId, userId: null, source: "PERSON_LINE", rule: null, inherited: input.contextCode !== ADMINISTRATIVE, why: "This person's own reporting line." };
  }
  const line = org.positions.get(input.positionId ?? employee?.positionId ?? "")?.reportsToPositionId ?? null;
  if (line) return { status: "FOUND", positionId: line, userId: null, source: "POSITION_LINE", rule: null, inherited: true, why: "The position's reporting line." };
  return { status: "NONE", why: "The position has no reporting line." };
}

export function describeScope(org: OrgSnapshot, type: string, id: string | null): string {
  switch (type) {
    case "EMPLOYEE":
      return org.employees.get(id ?? "")?.name ?? "one person";
    case "POSITION": {
      const p = org.positions.get(id ?? "");
      return p ? `${p.title}${p.code ? ` (${p.code})` : ""}` : "one position";
    }
    case "DEPARTMENT":
      return org.departments.get(id ?? "")?.name ?? "one department";
    case "LOCATION":
      return org.locations.get(id ?? "")?.name ?? "one location";
    case "PROFILE":
      return org.profiles.get(id ?? "")?.name ?? "one employment profile";
    case "CLASSIFICATION":
      return "a job classification";
    default:
      return "the whole organisation";
  }
}

/** Would making `officer` the manager of `seat` close a loop? */
export function wouldCreateReportingLoop(positions: ReadonlyMap<string, { reportsToPositionId: string | null }>, seatId: string, managerId: string | null): boolean {
  const seen = new Set<string>([seatId]);
  let current = managerId;
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    current = positions.get(current)?.reportsToPositionId ?? null;
  }
  return false;
}
