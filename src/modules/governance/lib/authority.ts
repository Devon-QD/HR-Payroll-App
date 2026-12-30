/**
 * Authority Resolver and fallback engine. Pure.
 *
 * An officer acts only when all three hold, at routing and again when they
 * decide: available, has system access, has authority for this request.
 */
import { ancestry, contextChain, describeScope, resolveRelationship } from "./rules";
import {
  CONFLICT_OF_INTEREST,
  inDates,
  SUBJECT_ACTIONS,
  type ActingAppointment,
  type Authority,
  type Coverage,
  type FallbackStep,
  type HumanAction,
  type OrgSnapshot,
  type RequestContext,
  type Stage,
  type StageSelector,
  TOP_MANAGERS,
} from "./model";

const MAX_HOPS = 50;

export type Capacity = "PRIMARY" | "ACTING" | "TEMPORARY" | "ALTERNATE" | "EQUIVALENT" | "SUPERIOR" | "GROUP" | "POOL" | "MANUAL" | "EMPLOYEE";

export const CAPACITY_LABEL: Record<Capacity, string> = {
  PRIMARY: "Own authority",
  ACTING: "Acting in the position",
  TEMPORARY: "Temporary signing authority",
  ALTERNATE: "Standing alternate",
  EQUIVALENT: "Equivalent manager",
  SUPERIOR: "Escalated to superior",
  GROUP: "Group member",
  POOL: "Anyone with the permission",
  MANUAL: "Assigned by an administrator",
  EMPLOYEE: "The employee themselves",
};

export type Officer = {
  /** Null only for POOL. */
  userId: string | null;
  employeeId: string | null;
  positionId: string | null;
  name: string;
  positionTitle: string | null;
  capacity: Capacity;
  capabilityCode: string | null;
  /** The officer whose authority is used, when it is not their own. */
  onBehalfOf: { userId: string | null; positionId: string | null; name: string; positionTitle: string | null } | null;
  coverageId: string | null;
  authorityReference: string | null;
};

export type TraceStep = { step: string; officer: string | null; ok: boolean; note: string };
export type StageResolution =
  | { status: "RESOLVED"; officers: Officer[]; required: number; trace: TraceStep[]; /** Nobody stands above the person, so this is who was chosen to decide for them. */ atTop?: true }
  /** Optional stage with nobody to act. */
  | { status: "PASSED_OVER"; trace: TraceStep[]; reason: string }
  | { status: "HELD"; trace: TraceStep[]; reason: string };

export type Need = { action: HumanAction; request: RequestContext };

// ---------------------------------------------------------------- scope and authority

function coversRequestType(org: OrgSnapshot, types: string[], requestType: string): boolean {
  if (types.includes("*")) return true;
  const chain = contextChain(org.contexts, requestType);
  return types.some((t) => chain.includes(t));
}

export function scopeIncludes(org: OrgSnapshot, scopeType: string | null, scopeId: string | null, request: RequestContext): boolean {
  if (!scopeType || scopeType === "ORGANIZATION") return true;
  const subject = org.employees.get(request.subjectEmployeeId);
  const seat = org.positions.get(request.positionId ?? subject?.positionId ?? "");
  if (scopeType === "EMPLOYEE") return scopeId === request.subjectEmployeeId;
  if (scopeType === "DEPARTMENT") {
    const department = request.positionId ? seat?.departmentId : (subject?.departmentId ?? seat?.departmentId);
    return scopeId != null && ancestry(org.departments, department).includes(scopeId);
  }
  if (scopeType === "LOCATION") return scopeId != null && ancestry(org.locations, seat?.locationId).includes(scopeId);
  return false;
}

/** An unknown size never passes a limit. */
const withinLimit = (value: number | null, limit: number | null) => limit == null || (value != null && value <= limit);

export function authorityCovers(org: OrgSnapshot, a: Authority, need: Need): boolean {
  return (
    !a.revokedAt &&
    inDates(need.request.asOf, a.effectiveFrom, a.effectiveTo) &&
    a.actions.includes(need.action) &&
    coversRequestType(org, a.requestTypes, need.request.requestType) &&
    scopeIncludes(org, a.scopeType, a.scopeId, need.request) &&
    withinLimit(need.request.days, a.maxDays) &&
    withinLimit(need.request.amount, a.maxAmount)
  );
}

/** Every seat a person is in, acting ones too. */
function allSeatsOf(org: OrgSnapshot, userId: string): string[] {
  const employee = org.employees.get(org.users.get(userId)?.employeeId ?? "");
  return employee ? [...(employee.positionId ? [employee.positionId] : []), ...employee.secondaryPositionIds] : [];
}

/** The seats whose standing powers are theirs. Acting in a seat lends none of them. */
export function seatsOf(org: OrgSnapshot, userId: string): string[] {
  const employee = org.employees.get(org.users.get(userId)?.employeeId ?? "");
  return allSeatsOf(org, userId).filter((id) => id === employee?.positionId || !employee?.actingPositionIds.includes(id));
}

/** Signing authorities a person holds in their own right. Never through cover or an acting appointment. */
export function authoritiesOf(org: OrgSnapshot, userId: string, at: Date): Authority[] {
  const seats = seatsOf(org, userId);
  return org.authorities.filter((a) => {
    if (a.holderType === "USER") return a.holderId === userId;
    if (a.holderType === "POSITION") return seats.includes(a.holderId);
    if (a.holderType === "ACTING") return false;
    return groupMembers(org, a.holderId, at).includes(userId);
  });
}

export function findAuthority(org: OrgSnapshot, userId: string, need: Need): Authority | null {
  return authoritiesOf(org, userId, need.request.asOf).find((a) => authorityCovers(org, a, need)) ?? null;
}

/** What an acting appointment lets its holder sign, for this. Null = nothing. */
export function actingAuthority(org: OrgSnapshot, appointment: ActingAppointment, need: Need): Authority | null {
  if (!inDates(need.request.asOf, appointment.from, appointment.to)) return null;
  return org.authorities.find((a) => a.holderType === "ACTING" && a.holderId === appointment.id && authorityCovers(org, a, need)) ?? null;
}

/** Live members; `userId` is null for a vacant seat. */
function groupSeats(org: OrgSnapshot, groupId: string, at: Date): { userId: string | null; positionId: string | null }[] {
  const group = org.groups.get(groupId);
  if (!group?.isActive) return [];
  const out: { userId: string | null; positionId: string | null }[] = [];
  for (const m of group.members) {
    if (m.endedAt || !inDates(at, m.from, m.to)) continue;
    const userId = m.userId ?? usersInSeat(org, m.positionId)[0] ?? null;
    if (!userId || !out.some((o) => o.userId === userId)) out.push({ userId, positionId: m.userId ? null : m.positionId });
  }
  return out;
}

export function groupMembers(org: OrgSnapshot, groupId: string, at: Date): string[] {
  return groupSeats(org, groupId, at).flatMap((m) => m.userId ?? []);
}

/** Accounts of the people who hold a seat, not of anyone only acting in it. */
export function usersInSeat(org: OrgSnapshot, positionId: string | null): string[] {
  const seat = positionId ? org.positions.get(positionId) : undefined;
  if (!seat || !seat.isActive) return [];
  return seat.holderIds
    .map((id) => org.employees.get(id))
    .filter((e) => e && (e.positionId === seat.id || !e.actingPositionIds.includes(seat.id)))
    .map((e) => e!.userId)
    .filter((id): id is string => Boolean(id));
}

// ---------------------------------------------------------------- one officer

export type Check = { ok: boolean; kind: "OK" | "ACCESS" | "AVAILABILITY" | "CONFLICT"; note: string };

export function isAway(org: OrgSnapshot, employeeId: string | null, at: Date): boolean {
  return employeeId != null && org.absences.some((a) => a.employeeId === employeeId && inDates(at, a.from, a.to));
}

/** The request as one stage judges it. */
export const atStage = (request: RequestContext, stage: Stage): RequestContext => (stage.waitForOfficer ? { ...request, ignoreAway: true } : request);

/** System access, availability and conflict of interest. Authority is separate. */
export function checkOfficer(org: OrgSnapshot, userId: string, request: RequestContext, excluded?: ReadonlySet<string>): Check {
  const user = org.users.get(userId);
  if (!user) return { ok: false, kind: "ACCESS", note: "has no account here" };
  if (!user.isActive) return { ok: false, kind: "ACCESS", note: "account is switched off" };
  const employee = user.employeeId ? org.employees.get(user.employeeId) : undefined;
  if (employee) {
    if (employee.id === request.subjectEmployeeId) return { ok: false, kind: "CONFLICT", note: "is the person the request is for" };
    if (employee.isBoard) return { ok: false, kind: "CONFLICT", note: "is a Board member" };
    if (["SUSPENDED", "TERMINATED", "RETIRED", "INACTIVE"].includes(employee.status)) return { ok: false, kind: "AVAILABILITY", note: "is suspended or has left" };
  } else if (org.employees.get(request.subjectEmployeeId)?.userId === userId) {
    return { ok: false, kind: "CONFLICT", note: "is the person the request is for" };
  }
  const barred = org.rules.some((r) => {
    if (r.kind !== "RELATIONSHIP" || r.contextCode !== CONFLICT_OF_INTEREST || r.endedAt || !inDates(request.asOf, r.effectiveFrom, r.effectiveTo)) return false;
    const concerned = r.scopeType === "EMPLOYEE" ? r.scopeId === request.subjectEmployeeId : scopeIncludes(org, r.scopeType, r.scopeId, request);
    return concerned && (r.targetUserId === userId || (r.targetPositionId != null && allSeatsOf(org, userId).includes(r.targetPositionId)));
  });
  if (barred) return { ok: false, kind: "CONFLICT", note: "has a recorded conflict of interest" };
  if (request.excludedUserIds?.includes(userId)) return { ok: false, kind: "CONFLICT", note: "already took part in what this is about" };
  if (excluded?.has(userId)) return { ok: false, kind: "CONFLICT", note: "already has another part in this request" };
  if (employee && !request.ignoreAway && (employee.status === "ON_LEAVE" || isAway(org, employee.id, request.asOf))) return { ok: false, kind: "AVAILABILITY", note: "is away" };
  return { ok: true, kind: "OK", note: "available" };
}

function toOfficer(org: OrgSnapshot, userId: string, capacity: Capacity, seatId?: string | null): Officer {
  const user = org.users.get(userId);
  const employee = org.employees.get(user?.employeeId ?? "");
  const seat = org.positions.get(seatId ?? employee?.positionId ?? "");
  return {
    userId,
    employeeId: employee?.id ?? null,
    positionId: seat?.id ?? null,
    name: user?.name ?? employee?.name ?? "Unknown",
    positionTitle: seat?.title ?? null,
    capacity,
    capabilityCode: null,
    onBehalfOf: null,
    coverageId: null,
    authorityReference: null,
  };
}

// ---------------------------------------------------------------- coverage

/** Live, in scope, and within its own limits. Says nothing about the source. */
export function coverageApplies(org: OrgSnapshot, c: Coverage, need: Need): boolean {
  if (c.revokedAt || !inDates(need.request.asOf, c.startsOn, c.endsOn)) return false;
  const chain = contextChain(org.contexts, need.request.requestType);
  const typeOk = c.requestTypes.length ? coversRequestType(org, c.requestTypes, need.request.requestType) : c.workflowKey == null || chain.includes(c.workflowKey);
  return (
    typeOk &&
    (c.actions.length === 0 || c.actions.includes(need.action)) &&
    scopeIncludes(org, c.scopeType, c.scopeId, need.request) &&
    withinLimit(need.request.days, c.maxDays) &&
    withinLimit(need.request.amount, c.maxAmount)
  );
}

/**
 * Cover never exceeds its source. If the cover names a signing authority it
 * must still be live and cover this; if the organisation requires explicit
 * authority the absent officer must hold one.
 */
export function coverageIsBacked(org: OrgSnapshot, c: Coverage, need: Need): boolean {
  if (c.sourceAuthorityId) {
    const source = org.authorities.find((a) => a.id === c.sourceAuthorityId);
    return Boolean(source && authoritiesOf(org, c.fromUserId, need.request.asOf).includes(source) && authorityCovers(org, source, need));
  }
  if (c.parentDelegationId) {
    const parent = org.coverages.find((p) => p.id === c.parentDelegationId);
    return Boolean(parent && parent.allowSubdelegation && parent.toUserId === c.fromUserId && parent.id !== c.id && coverageApplies(org, parent, need) && !parent.parentDelegationId && coverageIsBacked(org, parent, need));
  }
  return !org.policy.requireExplicitAuthority || findAuthority(org, c.fromUserId, need) != null;
}

/** People covering `fromUserId` for this, best first (named cover before general). */
export function coversFor(org: OrgSnapshot, fromUserId: string, kind: Coverage["kind"], need: Need): Coverage[] {
  const breadth = (c: Coverage) => (c.requestTypes.length ? 0 : 1) + (c.scopeType && c.scopeType !== "ORGANIZATION" ? 0 : 2);
  return org.coverages
    // Passing cover on needs the parent's permission, checked by coverageIsBacked.
    .filter((c) => c.kind === kind && c.fromUserId === fromUserId && coverageApplies(org, c, need) && coverageIsBacked(org, c, need))
    .sort((a, b) => breadth(a) - breadth(b) || dayOrder(b) - dayOrder(a) || a.id.localeCompare(b.id));
}
const dayOrder = (c: Coverage) => c.startsOn.getTime();

/** Would `from -> to` let authority travel in a circle over these dates? */
export function wouldCreateCoverageLoop(
  coverages: Pick<Coverage, "fromUserId" | "toUserId" | "startsOn" | "endsOn" | "revokedAt">[],
  next: { fromUserId: string; toUserId: string; startsOn: Date; endsOn: Date | null },
): boolean {
  if (next.fromUserId === next.toUserId) return true;
  const live = coverages.filter((c) => !c.revokedAt && (c.endsOn == null || c.endsOn >= next.startsOn) && (next.endsOn == null || c.startsOn <= next.endsOn));
  const seen = new Set<string>();
  const queue = [next.toUserId];
  while (queue.length) {
    const at = queue.pop()!;
    if (at === next.fromUserId) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const c of live) if (c.fromUserId === at) queue.push(c.toUserId);
  }
  return false;
}

// ---------------------------------------------------------------- stage resolution

/** The seat or person a stage is meant for, whether or not they can act. */
type Primary = { userId: string | null; positionId: string | null; contextCode: string; why: string };

function officerOf(org: OrgSnapshot, employeeId: string | null, positionId: string | null, contextCode: string, at: Date) {
  const found = resolveRelationship(org, { employeeId, positionId, contextCode, at });
  if (found.status !== "FOUND") return found;
  return { status: "FOUND" as const, primary: { userId: found.userId ?? usersInSeat(org, found.positionId)[0] ?? null, positionId: found.positionId, contextCode, why: found.why } };
}

/** One step up the same functional line from an officer or an empty seat. */
function superiorOf(org: OrgSnapshot, p: Primary, at: Date): Primary | null {
  const employeeId = p.userId ? (org.users.get(p.userId)?.employeeId ?? null) : null;
  const ownSeat = employeeId ? (org.employees.get(employeeId)?.positionId ?? null) : null;
  const found = officerOf(org, employeeId, p.positionId && p.positionId !== ownSeat ? p.positionId : employeeId ? null : p.positionId, p.contextCode, at);
  return found.status === "FOUND" ? { ...found.primary, why: "Next officer up the line." } : null;
}

function skipGovernance(org: OrgSnapshot, start: Primary | null, at: Date, trace: TraceStep[]): Primary | null {
  let p = start;
  for (let i = 0; p && i < MAX_HOPS; i += 1) {
    const seat = p.positionId ? org.positions.get(p.positionId) : undefined;
    if (!seat?.isGovernance) return p;
    trace.push({ step: "PRIMARY", officer: seat.title, ok: false, note: "Board seats do not act on requests." });
    p = superiorOf(org, { ...p, userId: null }, at);
  }
  return null;
}

function headOf(org: OrgSnapshot, request: RequestContext) {
  const subject = org.employees.get(request.subjectEmployeeId);
  const seat = org.positions.get(request.positionId ?? subject?.positionId ?? "");
  const departmentId = request.positionId ? seat?.departmentId : (subject?.departmentId ?? seat?.departmentId);
  const department = ancestry(org.departments, departmentId).map((id) => org.departments.get(id)).find((d) => d?.managerPositionId);
  return { headId: seat?.headPositionId ?? department?.managerPositionId ?? null, department, departmentId };
}

type Attempt = { officer: Officer } | null;

function label(org: OrgSnapshot, p: Primary): string {
  const seat = p.positionId ? org.positions.get(p.positionId) : undefined;
  const user = p.userId ? org.users.get(p.userId) : undefined;
  return user ? `${user.name}${seat ? `, ${seat.title}` : ""}` : (seat?.title ?? "Nobody");
}

function tryPrimary(org: OrgSnapshot, p: Primary, need: Need, excluded: ReadonlySet<string>, trace: TraceStep[], step: "PRIMARY" | "SUPERIOR"): Attempt {
  if (!p.userId) {
    trace.push({ step, officer: label(org, p), ok: false, note: "The position is vacant, or its holder has no account." });
    return null;
  }
  const check = checkOfficer(org, p.userId, need.request, excluded);
  if (!check.ok) {
    trace.push({ step, officer: label(org, p), ok: false, note: `${org.users.get(p.userId)?.name ?? "The officer"} ${check.note}.` });
    return null;
  }
  const authority = findAuthority(org, p.userId, need);
  const implied = !org.policy.requireExplicitAuthority && (step === "PRIMARY" || org.policy.superiorsHoldAuthority);
  if (!authority && !implied) {
    trace.push({ step, officer: label(org, p), ok: false, note: "Holds no signing authority for this." });
    return null;
  }
  trace.push({ step, officer: label(org, p), ok: true, note: authority ? `${p.why} Signs under ${authority.reference}.` : p.why });
  const officer = toOfficer(org, p.userId, step, p.positionId);
  officer.authorityReference = authority?.reference ?? null;
  return { officer };
}

/**
 * Whoever is acting in the seat, when it is vacant or its holder is away. The
 * appointment alone gives nothing: they sign only what they were given for it.
 */
function tryActing(org: OrgSnapshot, p: Primary, need: Need, excluded: ReadonlySet<string>, trace: TraceStep[]): Attempt {
  const seat = org.positions.get(p.positionId ?? "");
  if (!seat?.isActive) return null;
  // The holder's own request goes up the line, never to whoever stands in for them.
  if (seat.holderIds.includes(need.request.subjectEmployeeId)) return null;
  if (p.userId) {
    const holder = checkOfficer(org, p.userId, need.request, excluded);
    if (holder.ok || holder.kind === "CONFLICT") return null;
  }
  const live = org.acting.filter((a) => a.positionId === seat.id && inDates(need.request.asOf, a.from, a.to)).sort((a, b) => b.from.getTime() - a.from.getTime() || a.id.localeCompare(b.id));
  for (const appointment of live) {
    const person = org.employees.get(appointment.employeeId);
    const say = (ok: boolean, note: string) => trace.push({ step: "ACTING", officer: `${person?.name ?? "Someone"}, acting ${seat.title}`, ok, note });
    if (!person?.userId) { say(false, "Has no account to sign with."); continue; }
    const authority = actingAuthority(org, appointment, need);
    if (!authority) { say(false, "Acts in the position, but was not given signing authority for this."); continue; }
    const check = checkOfficer(org, person.userId, need.request, excluded);
    if (!check.ok) { say(false, `${person.name} ${check.note}.`); continue; }
    say(true, `Acts in the position. Signs under ${authority.reference}.`);
    return { officer: { ...toOfficer(org, person.userId, "ACTING", seat.id), onBehalfOf: behalf(org, p), authorityReference: authority.reference } };
  }
  return null;
}

function behalf(org: OrgSnapshot, p: Primary): Officer["onBehalfOf"] {
  const seat = org.positions.get(p.positionId ?? org.employees.get(org.users.get(p.userId ?? "")?.employeeId ?? "")?.positionId ?? "");
  return { userId: p.userId, positionId: seat?.id ?? null, name: org.users.get(p.userId ?? "")?.name ?? seat?.title ?? "the officer", positionTitle: seat?.title ?? null };
}

function tryCover(org: OrgSnapshot, p: Primary, kind: Coverage["kind"], need: Need, excluded: ReadonlySet<string>, trace: TraceStep[], usesBackup: boolean): Attempt {
  const step = kind === "DELEGATION" ? "TEMPORARY" : "ALTERNATE";
  // The employee's own backup approver (set on the Organization page) comes first.
  const backupId = kind === "ALTERNATE" && usesBackup ? org.backups.get(need.request.subjectEmployeeId) : undefined;
  if (backupId && backupId !== p.userId) {
    const check = checkOfficer(org, backupId, need.request, excluded);
    const name = org.users.get(backupId)?.name ?? "Backup approver";
    const allowed = !org.policy.requireExplicitAuthority || findAuthority(org, backupId, need) != null;
    trace.push({ step, officer: name, ok: check.ok && allowed, note: check.ok ? (allowed ? "This employee's backup approver." : "Holds no signing authority for this.") : `${name} ${check.note}.` });
    if (check.ok && allowed) return { officer: { ...toOfficer(org, backupId, "ALTERNATE"), onBehalfOf: behalf(org, p) } };
  }
  if (!p.userId) return null;
  for (const cover of coversFor(org, p.userId, kind, need)) {
    const check = checkOfficer(org, cover.toUserId, need.request, excluded);
    const name = org.users.get(cover.toUserId)?.name ?? "Substitute";
    trace.push({ step, officer: name, ok: check.ok, note: check.ok ? `${kind === "DELEGATION" ? "Temporary signing authority" : "Standing alternate"}${cover.reference ? ` ${cover.reference}` : ""} from ${org.users.get(p.userId)?.name ?? "the officer"}.` : `${name} ${check.note}.` });
    if (check.ok) {
      return { officer: { ...toOfficer(org, cover.toUserId, step), onBehalfOf: behalf(org, p), coverageId: cover.id, authorityReference: cover.reference } };
    }
  }
  return null;
}

function tryEquivalent(org: OrgSnapshot, p: Primary, need: Need, excluded: ReadonlySet<string>, trace: TraceStep[]): Attempt {
  const seat = org.positions.get(p.positionId ?? seatsOf(org, p.userId ?? "")[0] ?? "");
  if (!seat || seat.managementLevel == null) return null;
  const found: { userId: string; seatId: string; near: number; reference: string; code: string }[] = [];
  for (const other of org.positions.values()) {
    if (other.id === seat.id || other.isGovernance || other.managementLevel !== seat.managementLevel) continue;
    for (const userId of usersInSeat(org, other.id)) {
      if (userId === p.userId || !checkOfficer(org, userId, need.request, excluded).ok) continue;
      // The same level is never enough: this always needs a signing authority.
      const authority = findAuthority(org, userId, need);
      if (authority) found.push({ userId, seatId: other.id, near: other.departmentId === seat.departmentId ? 0 : 1, reference: authority.reference, code: `${other.code ?? "~"}${other.title}` });
    }
  }
  found.sort((a, b) => a.near - b.near || a.code.localeCompare(b.code) || a.userId.localeCompare(b.userId));
  const best = found[0];
  if (!best) {
    trace.push({ step: "EQUIVALENT", officer: null, ok: false, note: "No available manager at the same level holds a signing authority for this." });
    return null;
  }
  const officer = { ...toOfficer(org, best.userId, "EQUIVALENT", best.seatId), onBehalfOf: behalf(org, p), authorityReference: best.reference };
  trace.push({ step: "EQUIVALENT", officer: officer.name, ok: true, note: `Same management level, and signs under ${best.reference}.` });
  return { officer };
}

function trySuperiors(org: OrgSnapshot, start: Primary, need: Need, excluded: ReadonlySet<string>, trace: TraceStep[], order: FallbackStep[]): Attempt {
  const seen = new Set<string>([start.userId ?? start.positionId ?? ""]);
  let p = skipGovernance(org, superiorOf(org, start, need.request.asOf), need.request.asOf, trace);
  for (let hop = 0; p && hop < MAX_HOPS; hop += 1) {
    const key = p.userId ?? p.positionId ?? "";
    if (seen.has(key)) {
      trace.push({ step: "SUPERIOR", officer: label(org, p), ok: false, note: "The line goes round in a circle here." });
      return null;
    }
    seen.add(key);
    const direct = tryPrimary(org, p, need, excluded, trace, "SUPERIOR");
    if (direct) return { officer: { ...direct.officer, onBehalfOf: behalf(org, start) } };
    const acting = tryActing(org, p, need, excluded, trace);
    if (acting) return acting;
    // A superior who is away may have left cover too.
    if (order.includes("TEMPORARY")) {
      const covered = tryCover(org, p, "DELEGATION", need, excluded, trace, false);
      if (covered) return covered;
    }
    p = skipGovernance(org, superiorOf(org, p, need.request.asOf), need.request.asOf, trace);
  }
  return null;
}

function withFallback(org: OrgSnapshot, primary: Primary, stage: Stage, need: Need, excluded: ReadonlySet<string>, trace: TraceStep[], usesBackup: boolean): Attempt {
  const order = stage.fallback ?? org.policy.fallback;
  for (const step of order) {
    const attempt =
      // Whoever acts in the seat stands where its holder would, so the saved order needs no new step.
      step === "PRIMARY" ? (tryPrimary(org, primary, need, excluded, trace, "PRIMARY") ?? tryActing(org, primary, need, excluded, trace))
      : step === "TEMPORARY" ? tryCover(org, primary, "DELEGATION", need, excluded, trace, false)
      : step === "ALTERNATE" ? tryCover(org, primary, "ALTERNATE", need, excluded, trace, usesBackup)
      : step === "EQUIVALENT" ? tryEquivalent(org, primary, need, excluded, trace)
      : trySuperiors(org, primary, need, excluded, trace, order);
    if (attempt) return attempt;
  }
  return null;
}

/** What stood in the way, in the order it was tried, so the person reading it knows what to correct. */
export function whyNobody(trace: readonly TraceStep[]): string {
  const said = trace.filter((t) => !t.ok).map((t) => (t.officer && !t.note.startsWith(t.officer.split(",")[0]!) ? `${t.officer}: ${t.note}` : t.note));
  const first = [...new Set(said)].slice(0, 3);
  return first.length ? `Nobody can act. ${first.join(" ")}` : "Nobody can act. No officer is set for this person.";
}

function none(stage: Stage, trace: TraceStep[], reason: string): StageResolution {
  return stage.mandatory ? { status: "HELD", trace, reason } : { status: "PASSED_OVER", trace, reason };
}

/**
 * Who acts on a stage now. `excluded` are people who may not (independent
 * review, or a "different officer" policy).
 */
export function resolveStage(org: OrgSnapshot, stage: Stage, given: RequestContext, excluded: ReadonlySet<string> = new Set()): StageResolution {
  const found = resolveOnLine(org, stage, given, excluded);
  if (found.status === "RESOLVED" || stage.selector.kind === "SUBJECT" || stage.selector.kind === "BETWEEN") return found;
  return decidedAtTheTop(org, stage, atStage(given, stage), excluded, found.trace) ?? found;
}

/** Everyone above this person who has a name and is not on the Board, nearest first. */
export function lineAbove(org: OrgSnapshot, request: RequestContext, contextCode = request.requestType): { userId: string | null; positionId: string | null; why: string }[] {
  const found = officerOf(org, request.subjectEmployeeId, request.positionId ?? null, contextCode, request.asOf);
  const line: Primary[] = [], seen = new Set<string>();
  let p = found.status === "FOUND" ? skipGovernance(org, found.primary, request.asOf, []) : null;
  while (p && line.length < MAX_HOPS && !seen.has(p.userId ?? p.positionId ?? "")) {
    seen.add(p.userId ?? p.positionId ?? "");
    line.push(p);
    p = skipGovernance(org, superiorOf(org, p, request.asOf), request.asOf, []);
  }
  return line.filter((x) => x.userId !== org.employees.get(request.subjectEmployeeId)?.userId || !x.userId);
}

/** Requests that went to whoever manages them when nobody stood above, before a decider could be named. */
const MANAGERS_BY_DEFAULT = new Set(["expense.claim", "registry.requisition"]);
/** Whoever manages each kind of request. */
export function managersOf(org: OrgSnapshot, requestType: string): string {
  const chain = contextChain(org.contexts, requestType);
  return chain.includes("appraisal") ? "people.manage" : chain.includes("expense.claim") ? "payroll.manage" : chain.includes("registry.requisition") ? "registry.manage" : chain.includes("inventory.request") ? "inventory.issue" : "leave.manage";
}
export const MANAGER_CODES = ["leave.manage", "people.manage", "payroll.manage", "registry.manage", "inventory.issue"] as const;
const MANAGERS: Record<string, string> = { "leave.manage": "HR", "people.manage": "HR", "payroll.manage": "Payroll", "registry.manage": "A Registry manager", "inventory.issue": "The stores officer" };
export const managersName = (code: string): string | null => MANAGERS[code] ?? null;
/** The same, inside a sentence: "a Registry manager", but "HR". */
export const managersInText = (code: string): string | null => managersName(code)?.replace(/^(A|The) /, (w) => w.toLowerCase()) ?? null;

/** Nobody stands above the person at the top, so the organisation names who decides for them. Never themselves. */
function decidedAtTheTop(org: OrgSnapshot, stage: Stage, request: RequestContext, excluded: ReadonlySet<string>, trace: TraceStep[]): StageResolution | null {
  const decider = org.policy.topDecider ?? (MANAGERS_BY_DEFAULT.has(request.requestType) ? TOP_MANAGERS : null);
  if (!decider || officerOf(org, request.subjectEmployeeId, request.positionId ?? null, request.requestType, request.asOf).status === "CONFLICT") return null;
  if (lineAbove(org, request).some((p) => p.userId)) return null;
  const selector: StageSelector = decider === TOP_MANAGERS ? { kind: "CAPABILITY", capabilityCode: managersOf(org, request.requestType) } : { kind: "USER", userId: decider };
  const r = resolveOnLine(org, { ...stage, selector }, request, excluded);
  const why: TraceStep = { step: "PRIMARY", officer: null, ok: false, note: "Nobody stands above this person, so it goes to whoever was chosen to decide for them." };
  return r.status === "RESOLVED" ? { ...r, atTop: true, trace: [why, ...r.trace] } : { ...r, trace: [...trace, why, ...r.trace] };
}

function resolveOnLine(org: OrgSnapshot, stage: Stage, given: RequestContext, excluded: ReadonlySet<string>): StageResolution {
  const request = atStage(given, stage);
  const trace: TraceStep[] = [];
  const need: Need = { action: stage.action as HumanAction, request };
  const at = request.asOf;
  const selector = stage.selector;
  const subject = org.employees.get(request.subjectEmployeeId);
  if (selector.kind === "SUBJECT") {
    // Their own part, so no cover, no superior and no signing authority: only the employee can give it, away or not.
    const usable = SUBJECT_ACTIONS.has(stage.action) && subject?.userId != null && org.users.get(subject.userId)?.isActive === true;
    const reason = !SUBJECT_ACTIONS.has(stage.action) ? "An employee cannot decide their own request." : `${subject?.name ?? "The employee"} has no active sign-in.`;
    trace.push({ step: "PRIMARY", officer: subject?.name ?? null, ok: usable, note: usable ? "The employee the request is about." : reason });
    return usable ? { status: "RESOLVED", officers: [toOfficer(org, subject!.userId!, "EMPLOYEE", request.positionId)], required: 1, trace } : none(stage, trace, reason);
  }
  // Only ever told. A published workflow cannot name them to act.
  if (selector.kind === "BETWEEN") return none(stage, trace, "The people in between are only told.");
  const barred = new Set(excluded);
  if (stage.independent && request.initiatorUserId) barred.add(request.initiatorUserId);
  const single = (attempt: Attempt): StageResolution =>
    attempt ? { status: "RESOLVED", officers: [attempt.officer], required: 1, trace } : none(stage, trace, whyNobody(trace));

  if (selector.kind === "CAPABILITY") {
    const holders = (org.capabilityHolders.get(selector.capabilityCode) ?? []).filter((id) => checkOfficer(org, id, request, barred).ok);
    trace.push({ step: "PRIMARY", officer: null, ok: holders.length > 0, note: holders.length ? `${holders.length} available with ${selector.capabilityCode}.` : `Nobody available has ${selector.capabilityCode}.` });
    if (!holders.length) return none(stage, trace, managersInText(selector.capabilityCode) ? `Nobody available can act as ${managersInText(selector.capabilityCode)}.` : `Nobody available has the ${selector.capabilityCode} permission.`);
    return {
      status: "RESOLVED",
      required: 1,
      trace,
      officers: [{ userId: null, employeeId: null, positionId: null, name: "Anyone with the permission", positionTitle: null, capacity: "POOL", capabilityCode: selector.capabilityCode, onBehalfOf: null, coverageId: null, authorityReference: null }],
    };
  }

  if (selector.kind === "GROUP") {
    const group = org.groups.get(selector.groupId);
    let members = 0;
    const officers: Officer[] = [];
    for (const { userId, positionId } of groupSeats(org, selector.groupId, at)) {
      const taken = new Set([...barred, ...officers.map((o) => o.userId!)]);
      const p: Primary = { userId, positionId: null, contextCode: request.requestType, why: `Member of ${group?.name ?? "the group"}.` };
      // A member may be covered, but a committee seat never escalates upwards.
      const attempt = (userId ? tryPrimary(org, p, need, taken, trace, "PRIMARY") : null) ?? tryActing(org, { ...p, positionId }, need, taken, trace) ?? tryCover(org, p, "DELEGATION", need, taken, trace, false) ?? tryCover(org, p, "ALTERNATE", need, taken, trace, false);
      // A vacant seat counts only while someone may act in it.
      if (userId || attempt) members += 1;
      if (attempt) officers.push({ ...attempt.officer, capacity: attempt.officer.capacity === "PRIMARY" ? "GROUP" : attempt.officer.capacity });
    }
    const required = stage.decision.mode === "ANY" ? 1 : stage.decision.mode === "ALL" ? Math.max(1, members) : (stage.decision.count ?? 1);
    if (officers.length < required) return none(stage, trace, `${group?.name ?? "The group"} needs ${required} to act and ${officers.length} can.`);
    return { status: "RESOLVED", officers, required, trace };
  }

  if (selector.kind === "CHAIN") {
    for (const positionId of selector.positionIds) {
      const p: Primary = { userId: usersInSeat(org, positionId)[0] ?? null, positionId, contextCode: request.requestType, why: "Next in this stage's own list." };
      const attempt = tryPrimary(org, p, need, barred, trace, "PRIMARY") ?? tryActing(org, p, need, barred, trace) ?? tryCover(org, p, "DELEGATION", need, barred, trace, false);
      if (attempt) return single(attempt);
    }
    return single(null);
  }

  let primary: Primary | null = null;
  let usesBackup = false;
  if (selector.kind === "RELATIONSHIP" || selector.kind === "AUTHORITY") {
    const contextCode = selector.contextCode ?? request.requestType;
    const named = selector.kind === "RELATIONSHIP" && selector.level === 1 && !selector.contextCode ? request.namedOfficerUserId : null;
    const found = named
      ? { status: "FOUND" as const, primary: { userId: named, positionId: seatsOf(org, named)[0] ?? null, contextCode, why: "Already the supervisor for this one." } }
      : officerOf(org, request.subjectEmployeeId, request.positionId ?? null, contextCode, at);
    if (found.status === "CONFLICT") {
      trace.push({ step: "PRIMARY", officer: null, ok: false, note: found.why });
      // Never guess between two rules, even on an optional stage.
      return { status: "HELD", trace, reason: found.why };
    }
    if (found.status === "FOUND") primary = found.primary;
    else trace.push({ step: "PRIMARY", officer: null, ok: false, note: found.why });
    usesBackup = selector.kind === "RELATIONSHIP" && selector.level <= 1;
    if (selector.kind === "RELATIONSHIP") {
      for (let level = 2; primary && level <= selector.level; level += 1) {
        const next = superiorOf(org, primary, at);
        if (!next) trace.push({ step: "PRIMARY", officer: label(org, primary), ok: false, note: "Has nobody above them on this line." });
        primary = next;
      }
    } else {
      primary = skipGovernance(org, primary, at, trace);
      const signs = (p: Primary) => (p.userId != null && findAuthority(org, p.userId, need) != null) || tryActing(org, p, need, barred, []) != null;
      const seen = new Set<string>();
      while (primary && !seen.has(primary.userId ?? primary.positionId ?? "")) {
        seen.add(primary.userId ?? primary.positionId ?? "");
        if (signs(primary)) break;
        trace.push({ step: "PRIMARY", officer: label(org, primary), ok: false, note: "Holds no signing authority for this, so the next officer up was checked." });
        primary = skipGovernance(org, superiorOf(org, primary, at), at, trace);
      }
      if (primary && !signs(primary)) primary = null;
    }
    primary = skipGovernance(org, primary, at, trace);
  } else if (selector.kind === "DEPARTMENT_HEAD") {
    const { headId, department, departmentId } = headOf(org, request);
    if (!headId) {
      // A department without a head never stops a request: the reporting line has the answer.
      const found = officerOf(org, request.subjectEmployeeId, request.positionId ?? null, request.requestType, at);
      trace.push({ step: "PRIMARY", officer: null, ok: false, note: found.status === "FOUND" ? "The department has no head, so it goes to the person they report to." : `The department has no head. ${found.why}` });
      if (found.status === "CONFLICT") return { status: "HELD", trace, reason: found.why };
      if (found.status === "FOUND") { primary = skipGovernance(org, found.primary, at, trace); usesBackup = true; }
    } else primary = { userId: usersInSeat(org, headId)[0] ?? null, positionId: headId, contextCode: request.requestType, why: `Heads ${describeScope(org, "DEPARTMENT", department?.id ?? departmentId ?? null)}.` };
  } else if (selector.kind === "SENIOR") {
    const line = lineAbove(org, request).filter((p) => p.userId || p.positionId);
    const senior = line[Math.max(0, line.length - 2)];
    if (senior) primary = { userId: senior.userId, positionId: senior.positionId, contextCode: request.requestType, why: line.length > 1 ? "The senior manager on this person's line." : "Reports straight to the top, so there is no senior manager between." };
    else trace.push({ step: "PRIMARY", officer: null, ok: false, note: "Nobody stands above this person." });
  } else if (selector.kind === "POSITION") {
    const seat = org.positions.get(selector.positionId);
    if (seat) primary = { userId: usersInSeat(org, seat.id)[0] ?? null, positionId: seat.id, contextCode: request.requestType, why: "Named position." };
    else trace.push({ step: "PRIMARY", officer: null, ok: false, note: "The named position no longer exists." });
  } else {
    const userId = selector.kind === "USER" ? selector.userId : (org.employees.get(selector.employeeId)?.userId ?? null);
    primary = { userId, positionId: null, contextCode: request.requestType, why: "Named for this stage." };
  }
  return single(primary ? withFallback(org, primary, stage, need, barred, trace, usesBackup) : null);
}

/** Up the employee's line, from above their officer to below the approver. Nobody when the approver is not on that line. */
export function peopleBetween(org: OrgSnapshot, request: RequestContext, approvers: ReadonlySet<string>): string[] {
  const found = officerOf(org, request.subjectEmployeeId, request.positionId ?? null, request.requestType, request.asOf);
  let p: Primary | null = found.status === "FOUND" ? found.primary : null;
  if (!p || (p.userId && approvers.has(p.userId))) return [];
  const between: string[] = [], seen = new Set<string>();
  for (let hop = 0; hop < MAX_HOPS; hop += 1) {
    seen.add(p.userId ?? p.positionId ?? "");
    p = superiorOf(org, p, request.asOf);
    if (!p || seen.has(p.userId ?? p.positionId ?? "")) return [];
    if (p.userId && approvers.has(p.userId)) return between;
    if (p.userId) between.push(p.userId);
  }
  return [];
}

/** Accounts to tell about a stage. Being told gives no part in the request, so being away or without authority does not matter. */
export function toTell(org: OrgSnapshot, selectors: readonly StageSelector[], request: RequestContext, /** Who approves it, so the people in between can be found. */ approvers: ReadonlySet<string> = new Set()): { userIds: string[]; capabilityCodes: string[] } {
  const userIds = new Set<string>(), capabilityCodes = new Set<string>();
  const subject = org.employees.get(request.subjectEmployeeId);
  for (const s of selectors) {
    if (s.kind === "CAPABILITY") capabilityCodes.add(s.capabilityCode);
    if (s.kind === "USER") userIds.add(s.userId);
    if (s.kind === "EMPLOYEE") userIds.add(org.employees.get(s.employeeId)?.userId ?? "");
    if (s.kind === "GROUP") for (const id of groupMembers(org, s.groupId, request.asOf)) userIds.add(id);
    if (s.kind === "POSITION") for (const id of usersInSeat(org, s.positionId)) userIds.add(id);
    if (s.kind === "DEPARTMENT_HEAD") {
      const { headId } = headOf(org, request);
      const found = headId ? null : officerOf(org, subject?.id ?? null, request.positionId ?? null, request.requestType, request.asOf);
      for (const id of headId ? usersInSeat(org, headId) : found?.status === "FOUND" && found.primary.userId ? [found.primary.userId] : []) userIds.add(id);
    }
    if (s.kind === "SENIOR") { const line = lineAbove(org, request); userIds.add(line[Math.max(0, line.length - 2)]?.userId ?? ""); }
    if (s.kind === "BETWEEN") for (const id of peopleBetween(org, request, approvers)) userIds.add(id);
    if (s.kind === "RELATIONSHIP") {
      const found = officerOf(org, subject?.id ?? null, request.positionId ?? null, s.contextCode ?? request.requestType, request.asOf);
      let p: Primary | null = found.status === "FOUND" ? found.primary : null;
      for (let level = 2; p && level <= s.level; level += 1) p = superiorOf(org, p, request.asOf);
      if (p?.userId) userIds.add(p.userId);
    }
  }
  const mayKnow = (id: string) => { const check = checkOfficer(org, id, request); return check.ok || check.kind === "AVAILABILITY"; };
  return { userIds: [...userIds].filter((id) => id && mayKnow(id)), capabilityCodes: [...capabilityCodes] };
}

/** Whether the officer who normally answers for this request can act on its day. */
export function usualOfficerAvailable(org: OrgSnapshot, request: RequestContext): boolean {
  const found = officerOf(org, request.subjectEmployeeId, request.positionId ?? null, request.requestType, request.asOf);
  return found.status === "FOUND" && found.primary.userId != null && checkOfficer(org, found.primary.userId, request).ok;
}

// ---------------------------------------------------------------- at the moment of decision

export type ActorTask = { assigneeUserId: string | null; capabilityCode: string | null; delegationId: string | null; capacity: Capacity; onBehalfOfUserId: string | null; authorityReference: string | null };
export type ActorCheck =
  | { ok: true; capacity: Capacity; coverageId: string | null; onBehalfOfUserId: string | null; authorityReference: string | null }
  | { ok: false; message: string };

/**
 * May this signed-in person act on this task right now? A task in someone's
 * inbox is not proof: account, conflict of interest and the cover or
 * authority it rests on are all checked again. Someone on leave cannot act:
 * the request has moved, or is about to move, to whoever covers them.
 */
export function checkActor(org: OrgSnapshot, actorUserId: string, permissions: readonly string[], task: ActorTask, need: Need, excluded: ReadonlySet<string> = new Set()): ActorCheck {
  if (task.capacity === "EMPLOYEE") {
    const own = org.employees.get(need.request.subjectEmployeeId)?.userId === actorUserId && task.assigneeUserId === actorUserId;
    if (!own || !SUBJECT_ACTIONS.has(need.action)) return { ok: false, message: "Only the employee can complete this stage." };
    if (!org.users.get(actorUserId)?.isActive) return { ok: false, message: "Your account cannot act on requests." };
    return { ok: true, capacity: "EMPLOYEE", coverageId: null, onBehalfOfUserId: null, authorityReference: null };
  }
  const check = checkOfficer(org, actorUserId, need.request, excluded);
  if (!check.ok) {
    const message =
      check.kind === "CONFLICT" ? `You cannot act on this request: the officer ${check.note}.`
      : check.kind === "AVAILABILITY" ? "You are recorded as away or not in active service, so you cannot act on requests."
      : "Your account cannot act on requests.";
    return { ok: false, message };
  }

  if (!task.assigneeUserId) {
    return task.capabilityCode && permissions.includes(task.capabilityCode)
      ? { ok: true, capacity: "POOL", coverageId: null, onBehalfOfUserId: null, authorityReference: null }
      : { ok: false, message: "This stage is not waiting for you." };
  }
  if (task.assigneeUserId === actorUserId) {
    if (task.capacity === "ACTING") {
      const employeeId = org.users.get(actorUserId)?.employeeId;
      const still = org.acting.some((a) => a.employeeId === employeeId && actingAuthority(org, a, need)?.reference === task.authorityReference);
      if (!still) return { ok: false, message: "Your acting appointment, or what it lets you sign, has ended. The request will go to another officer." };
    } else if (task.delegationId) {
      const cover = org.coverages.find((c) => c.id === task.delegationId);
      if (!cover || !coverageApplies(org, cover, need) || !coverageIsBacked(org, cover, need)) {
        return { ok: false, message: "The authority this was given to you under has ended. The request will go to another officer." };
      }
    } else if (task.capacity === "EQUIVALENT" || org.policy.requireExplicitAuthority || (task.capacity === "SUPERIOR" && !org.policy.superiorsHoldAuthority)) {
      const own = findAuthority(org, actorUserId, need);
      if (!own) return { ok: false, message: "You no longer hold a signing authority for this request." };
      return { ok: true, capacity: task.capacity, coverageId: null, onBehalfOfUserId: task.onBehalfOfUserId, authorityReference: own.reference };
    }
    return { ok: true, capacity: task.capacity, coverageId: task.delegationId, onBehalfOfUserId: task.onBehalfOfUserId, authorityReference: task.authorityReference };
  }
  // Someone holding temporary authority from the assigned officer may act beside them.
  const cover = task.delegationId ? undefined : coversFor(org, task.assigneeUserId, "DELEGATION", need).find((c) => c.toUserId === actorUserId);
  if (cover) return { ok: true, capacity: "TEMPORARY", coverageId: cover.id, onBehalfOfUserId: task.assigneeUserId, authorityReference: cover.reference };
  return { ok: false, message: "This stage is not waiting for you." };
}
