/** Changes to relationships, signing authorities, groups and temporary cover. */
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { authoritiesOf, isAway, wouldCreateCoverageLoop } from "@/src/modules/governance/lib/authority";
import { HUMAN_ACTIONS, SCOPE_TYPES, dayFrom, dayNumber, inDates, type OrgSnapshot, type Rule, type ScopeType } from "@/src/modules/governance/lib/model";
import { contextChain, describeScope, findRuleConflicts } from "@/src/modules/governance/lib/rules";
import { enqueue, deliverSoon } from "@/src/modules/governance/services/outbox";
import { audit, changing, nextReference, refuse, type Actor, type Result, type Tx } from "@/src/modules/governance/services/shared";
import { formatDisplayDate } from "@/src/lib/format";

const today = () => dayFrom(dayNumber(new Date()));
const badDates = (from: Date, to: Date | null) => Number.isNaN(from.getTime()) || (to != null && (Number.isNaN(to.getTime()) || to < from));

function scopeExists(org: OrgSnapshot, type: string, id: string | null): boolean {
  if (type === "ORGANIZATION") return id == null;
  if (!id) return false;
  if (type === "EMPLOYEE") return org.employees.has(id);
  if (type === "POSITION") return org.positions.has(id);
  if (type === "DEPARTMENT") return org.departments.has(id);
  if (type === "LOCATION") return org.locations.has(id);
  return type === "CLASSIFICATION";
}

// ---------------------------------------------------------------- rules

export type RuleInput = { kind: "RELATIONSHIP" | "WORKFLOW"; contextCode: string; scopeType: ScopeType; scopeId: string | null; targetPositionId?: string | null; targetUserId?: string | null; templateId?: string | null; isMandatory?: boolean; effectiveFrom: Date; effectiveTo?: Date | null; reason?: string | null };

/**
 * Set one or many rules at once. A live rule with the same type and scope is
 * ended the day before, never edited, so history stays true.
 */
export async function setRules(actor: Actor, inputs: RuleInput[]): Promise<Result<{ created: number }>> {
  if (!inputs.length) return refuse("Nothing was chosen.");
  if (inputs.length > 500) return refuse("Change at most 500 at a time.");
  return changing(actor.organizationId, async (tx) => {
    const org = await loadOrgSnapshot(actor.organizationId, { db: tx });
    const templates = new Set((await tx.workflowTemplate.findMany({ where: { organizationId: actor.organizationId, isActive: true }, select: { id: true } })).map((t) => t.id));
    const next: Rule[] = [...org.rules];
    const ended: { id: string; endedAt: Date | null; effectiveTo: Date | null }[] = [];
    for (const input of inputs) {
      const to = input.effectiveTo ?? null;
      if (!org.contexts.has(input.contextCode)) return refuse("That relationship type does not exist.");
      if (!SCOPE_TYPES.includes(input.scopeType) || !scopeExists(org, input.scopeType, input.scopeId)) return refuse("That person, position or department was not found.");
      if (badDates(input.effectiveFrom, to)) return refuse("Check the dates. The last day must be on or after the first.");
      if (input.kind === "WORKFLOW" ? !templates.has(input.templateId ?? "") : (input.targetPositionId != null) === (input.targetUserId != null)) return refuse(input.kind === "WORKFLOW" ? "Choose a workflow." : "Choose one officer.");
      if (input.targetPositionId) {
        const seat = org.positions.get(input.targetPositionId);
        if (!seat?.isActive) return refuse("That position is not in use.");
        if (input.scopeType === "POSITION" && input.scopeId === seat.id) return refuse("A position cannot answer to itself.");
      }
      if (input.targetUserId && !org.users.get(input.targetUserId)?.isActive) return refuse("That person has no active account.");
      for (const r of next) {
        const sameSlot = r.kind === input.kind && r.contextCode === input.contextCode && r.scopeType === input.scopeType && r.scopeId === input.scopeId && r.isMandatory === (input.isMandatory ?? false) && !r.endedAt;
        // Several conflicts of interest may stand side by side.
        if (!sameSlot || input.contextCode === "conflict_of_interest" || (r.effectiveTo && r.effectiveTo < input.effectiveFrom) || (to && r.effectiveFrom > to)) continue;
        if (r.effectiveFrom >= input.effectiveFrom) ended.push({ id: r.id, endedAt: (r.endedAt = new Date()), effectiveTo: r.effectiveTo });
        else ended.push({ id: r.id, endedAt: null, effectiveTo: (r.effectiveTo = dayFrom(dayNumber(input.effectiveFrom) - 1)) });
      }
      next.push({ id: `new-${next.length}`, kind: input.kind, contextCode: input.contextCode, scopeType: input.scopeType, scopeId: input.scopeId, targetPositionId: input.targetPositionId ?? null, targetUserId: input.targetUserId ?? null, templateId: input.templateId ?? null, isMandatory: input.isMandatory ?? false, effectiveFrom: input.effectiveFrom, effectiveTo: to, endedAt: null });
    }
    if (findRuleConflicts(next.filter((r) => r.contextCode !== "conflict_of_interest"), today()).length) return refuse("This would leave two rules of the same strength. End the other one first.");
    for (const e of ended) await tx.governanceRule.update({ where: { id: e.id }, data: { effectiveTo: e.effectiveTo, ...(e.endedAt ? { endedAt: e.endedAt, endedByUserId: actor.userId } : {}) } });
    for (const input of inputs) {
      const rule = await tx.governanceRule.create({ data: { organizationId: actor.organizationId, kind: input.kind, contextCode: input.contextCode, scopeType: input.scopeType, scopeId: input.scopeId, targetPositionId: input.targetPositionId ?? null, targetUserId: input.targetUserId ?? null, templateId: input.templateId ?? null, isMandatory: input.isMandatory ?? false, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null, reason: input.reason?.trim() || null, createdByUserId: actor.userId } });
      await audit(tx, actor, { action: "CREATE", entityType: "GovernanceRule", entityId: rule.id, description: `Set "${org.contexts.get(input.contextCode)!.name}" for ${describeScope(org, input.scopeType, input.scopeId)}.`, after: rule });
    }
    return { ok: true, message: inputs.length === 1 ? "Saved." : `${inputs.length} changes saved.`, created: inputs.length };
  });
}

/** Back to what is inherited. The rule stays in history. */
export async function endRules(actor: Actor, ids: string[]): Promise<Result<{ ended: number }>> {
  return changing(actor.organizationId, async (tx) => {
    const rules = await tx.governanceRule.findMany({ where: { id: { in: ids }, organizationId: actor.organizationId, endedAt: null } });
    if (!rules.length) return refuse("That rule has already ended.");
    await tx.governanceRule.updateMany({ where: { id: { in: rules.map((r) => r.id) } }, data: { endedAt: new Date(), endedByUserId: actor.userId } });
    for (const rule of rules) await audit(tx, actor, { action: "END", entityType: "GovernanceRule", entityId: rule.id, description: "Ended a rule. The inherited setting applies again.", before: rule });
    return { ok: true, message: "Reset to the inherited setting.", ended: rules.length };
  });
}

export async function addContextType(actor: Actor, input: { name: string; parentCode: string | null; description?: string | null }): Promise<Result<{ code: string }>> {
  const name = input.name.trim().slice(0, 80);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!slug) return refuse("Give the type a name.");
  return changing(actor.organizationId, async (tx) => {
    const org = await loadOrgSnapshot(actor.organizationId, { db: tx });
    if (input.parentCode && !org.contexts.has(input.parentCode)) return refuse("The type it belongs under does not exist.");
    const code = input.parentCode ? `${input.parentCode}.${slug}` : slug;
    if (org.contexts.has(code) || (await tx.relationshipType.findFirst({ where: { organizationId: actor.organizationId, code } }))) return refuse("That type already exists.");
    const row = await tx.relationshipType.create({ data: { organizationId: actor.organizationId, code, name, parentCode: input.parentCode, description: input.description?.trim() || null } });
    await audit(tx, actor, { action: "CREATE", entityType: "RelationshipType", entityId: row.id, description: `Added the type "${name}".`, after: row });
    return { ok: true, message: "Added.", code };
  });
}

// ---------------------------------------------------------------- signing authorities

export type AuthorityInput = { name: string; holderType: "POSITION" | "USER" | "GROUP"; holderId: string; actions: string[]; requestTypes: string[]; scopeType: string; scopeId: string | null; maxDays?: number | null; maxAmount?: number | null; canDelegate?: boolean; effectiveFrom: Date; effectiveTo?: Date | null; reason?: string | null };
const validLimit = (n: number | null | undefined) => n == null || (Number.isFinite(n) && n > 0);

export async function grantAuthority(actor: Actor, input: AuthorityInput): Promise<Result<{ reference: string }>> {
  return changing(actor.organizationId, async (tx) => {
    const org = await loadOrgSnapshot(actor.organizationId, { db: tx });
    const holder = input.holderType === "POSITION" ? org.positions.get(input.holderId)?.title : input.holderType === "USER" ? org.users.get(input.holderId)?.name : org.groups.get(input.holderId)?.name;
    if (!holder) return refuse("Choose who holds this authority.");
    const problem = checkReach(org, input);
    if (problem) return refuse(problem);
    // Nobody gives themselves signing power.
    const holders = input.holderType === "USER" ? [input.holderId] : [...org.users.keys()].filter((id) => authoritiesOf({ ...org, authorities: [{ id: "x", reference: "", name: "", holderType: input.holderType, holderId: input.holderId, actions: [], requestTypes: [], scopeType: "ORGANIZATION", scopeId: null, maxDays: null, maxAmount: null, canDelegate: false, effectiveFrom: input.effectiveFrom, effectiveTo: null, revokedAt: null }] }, id, today()).length > 0);
    if (holders.includes(actor.userId)) return refuse("You cannot give yourself a signing authority. Ask another administrator.");
    const reference = await nextReference(tx, actor.organizationId, "SA", new Date());
    const row = await tx.signingAuthority.create({ data: { organizationId: actor.organizationId, reference, name: input.name.trim() || "Signing authority", holderType: input.holderType, holderId: input.holderId, actions: input.actions, requestTypes: input.requestTypes, scopeType: input.scopeType, scopeId: input.scopeId, maxDays: input.maxDays ?? null, maxAmount: input.maxAmount ?? null, canDelegate: input.canDelegate ?? false, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null, reason: input.reason?.trim() || null, grantedByUserId: actor.userId } });
    await audit(tx, actor, { action: "GRANT", entityType: "SigningAuthority", entityId: row.id, description: `Gave signing authority ${reference} to ${holder}.`, after: row });
    return { ok: true, message: `${reference} is in force.`, reference };
  });
}

function checkReach(org: OrgSnapshot, input: Pick<AuthorityInput, "actions" | "requestTypes" | "scopeType" | "scopeId" | "maxDays" | "maxAmount" | "effectiveFrom" | "effectiveTo">): string | null {
  if (!input.actions.length || input.actions.some((a) => !(HUMAN_ACTIONS as readonly string[]).includes(a))) return "Choose at least one action.";
  if (!input.requestTypes.length || input.requestTypes.some((t) => t !== "*" && !org.contexts.has(t))) return "Choose at least one kind of request.";
  if (!["ORGANIZATION", "LOCATION", "DEPARTMENT", "EMPLOYEE"].includes(input.scopeType) || !scopeExists(org, input.scopeType, input.scopeId)) return "Choose who it covers.";
  if (!validLimit(input.maxDays) || !validLimit(input.maxAmount)) return "Limits must be above zero.";
  if (badDates(input.effectiveFrom, input.effectiveTo ?? null)) return "Check the dates. The last day must be on or after the first.";
  return null;
}

export async function revokeAuthority(actor: Actor, id: string, reason: string): Promise<Result> {
  if (!reason.trim()) return refuse("Give a reason.");
  return changing(actor.organizationId, async (tx) => {
    const done = await tx.signingAuthority.updateMany({ where: { id, organizationId: actor.organizationId, revokedAt: null }, data: { revokedAt: new Date(), revokedByUserId: actor.userId, revokeReason: reason.trim() } });
    if (done.count !== 1) return refuse("That authority has already ended.");
    await audit(tx, actor, { action: "REVOKE", entityType: "SigningAuthority", entityId: id, description: "Revoked a signing authority.", after: { reason: reason.trim() } });
    return { ok: true, message: "Revoked. Waiting requests are being checked again." };
  });
}

// ---------------------------------------------------------------- groups

async function groupCode(tx: Tx, organizationId: string): Promise<string> {
  return `GRP-${String((await tx.authorityGroup.count({ where: { organizationId } })) + 1).padStart(3, "0")}`;
}

export async function saveGroup(actor: Actor, input: { id?: string | null; name: string; description?: string | null; members: { positionId?: string | null; userId?: string | null; isChair?: boolean }[] }): Promise<Result<{ groupId: string }>> {
  const name = input.name.trim().slice(0, 120);
  if (!name || !input.members.length) return refuse("A group needs a name and at least one member.");
  return changing(actor.organizationId, async (tx) => {
    const org = await loadOrgSnapshot(actor.organizationId, { db: tx });
    const key = (m: { positionId?: string | null; userId?: string | null }) => `${m.positionId ?? ""}|${m.userId ?? ""}`;
    if (input.members.some((m) => (m.positionId ? !org.positions.has(m.positionId) : !org.users.has(m.userId ?? ""))) || new Set(input.members.map(key)).size !== input.members.length) return refuse("Check the members. Each must exist and appear once.");
    if (await tx.authorityGroup.findFirst({ where: { organizationId: actor.organizationId, name: { equals: name, mode: "insensitive" }, ...(input.id ? { id: { not: input.id } } : {}) } })) return refuse("Another group has this name.");
    const before = input.id ? await tx.authorityGroup.findFirst({ where: { id: input.id, organizationId: actor.organizationId }, include: { members: { where: { endedAt: null } } } }) : null;
    if (input.id && !before) return refuse("That group was not found.");
    const group = before ? await tx.authorityGroup.update({ where: { id: before.id }, data: { name, description: input.description?.trim() || null } }) : await tx.authorityGroup.create({ data: { organizationId: actor.organizationId, code: await groupCode(tx, actor.organizationId), name, description: input.description?.trim() || null } });
    const wanted = new Map(input.members.map((m) => [key(m), m]));
    for (const m of before?.members ?? []) {
      const w = wanted.get(key(m));
      if (w && Boolean(w.isChair) === m.isChair) wanted.delete(key(m));
      else await tx.authorityGroupMember.update({ where: { id: m.id }, data: { endedAt: new Date() } });
    }
    for (const m of wanted.values()) await tx.authorityGroupMember.create({ data: { groupId: group.id, positionId: m.positionId || null, userId: m.positionId ? null : m.userId, isChair: Boolean(m.isChair), effectiveFrom: today(), createdByUserId: actor.userId } });
    await audit(tx, actor, { action: before ? "UPDATE" : "CREATE", entityType: "AuthorityGroup", entityId: group.id, description: `${before ? "Changed" : "Created"} the group "${name}".`, before: before?.members, after: input.members });
    return { ok: true, message: "Group saved.", groupId: group.id };
  });
}

// ---------------------------------------------------------------- temporary signing authority

export type CoverInput = {
  fromUserId: string; toUserId: string; actions: string[]; requestTypes: string[]; scopeType?: string | null; scopeId?: string | null; maxDays?: number | null; maxAmount?: number | null;
  startsOn: Date; endsOn: Date; reason: string; sourceAuthorityId?: string | null; parentDelegationId?: string | null; allowSubdelegation?: boolean; documentReference?: string | null; leaveRequestId?: string | null;
};

/** Who may authorise cover for an officer: an authority administrator, a superior, or the officer if their authority may be delegated. */
export function mayAuthoriseCover(org: OrgSnapshot, actorUserId: string, isAuthorityAdministrator: boolean, fromUserId: string, sourceAuthorityId: string | null): string | null {
  if (actorUserId === fromUserId) {
    return authoritiesOf(org, fromUserId, today()).some((a) => a.canDelegate && (!sourceAuthorityId || a.id === sourceAuthorityId)) ? null : "Your own authority cannot be passed on by you. Ask the officer above you to arrange cover.";
  }
  if (isAuthorityAdministrator) return null;
  let seat = org.positions.get(org.employees.get(org.users.get(fromUserId)?.employeeId ?? "")?.positionId ?? "");
  const mine = org.employees.get(org.users.get(actorUserId)?.employeeId ?? "");
  const seats = new Set([mine?.positionId, ...(mine?.secondaryPositionIds ?? [])]);
  const seen = new Set<string>();
  while (seat?.reportsToPositionId && !seen.has(seat.id)) {
    seen.add(seat.id);
    if (seats.has(seat.reportsToPositionId)) return null;
    seat = org.positions.get(seat.reportsToPositionId);
  }
  return "Only an officer above this person, or an authority administrator, can arrange their cover.";
}

export async function grantCover(actor: Actor, input: CoverInput, isAuthorityAdministrator: boolean): Promise<Result<{ reference: string; coverId: string }>> {
  const result = await changing(actor.organizationId, async (tx) => {
    const org = await loadOrgSnapshot(actor.organizationId, { db: tx });
    const from = org.users.get(input.fromUserId), to = org.users.get(input.toUserId);
    if (!from || !to) return refuse("Choose the officer and the person covering.");
    if (!input.reason.trim()) return refuse("Give a reason.");
    if (!to.isActive) return refuse(`${to.name} has no active account, so could not sign.`);
    const substitute = org.employees.get(to.employeeId ?? "");
    if (substitute?.isBoard || (substitute && !["ACTIVE", "ON_LEAVE"].includes(substitute.status))) return refuse(`${to.name} cannot hold signing authority.`);
    if (to.id === actor.userId && !isAuthorityAdministrator) return refuse("You cannot give this authority to yourself.");
    if (to.id === actor.userId && from.id !== actor.userId) return refuse("You cannot give yourself signing authority. Ask another administrator.");
    const barred = mayAuthoriseCover(org, actor.userId, isAuthorityAdministrator, from.id, input.sourceAuthorityId ?? null);
    if (barred) return refuse(barred);
    const scopeType = input.scopeType || "ORGANIZATION";
    const problem = checkReach(org, { ...input, scopeType, scopeId: input.scopeId ?? null, effectiveFrom: input.startsOn, effectiveTo: input.endsOn });
    if (problem) return refuse(problem);
    if (input.endsOn < today()) return refuse("These dates are in the past.");
    const beyond = beyondSource(org, input);
    if (beyond) return refuse(beyond);
    if (wouldCreateCoverageLoop(org.coverages, { fromUserId: from.id, toUserId: to.id, startsOn: input.startsOn, endsOn: input.endsOn })) return refuse("This would pass authority round in a circle between the same people.");
    const row = await tx.workflowDelegation.create({
      data: {
        organizationId: actor.organizationId, kind: "DELEGATION", reference: await nextReference(tx, actor.organizationId, "TAC", input.startsOn), fromUserId: from.id, toUserId: to.id, actions: input.actions, requestTypes: input.requestTypes, scopeType, scopeId: input.scopeId ?? null,
        maxDays: input.maxDays ?? null, maxAmount: input.maxAmount ?? null, startsOn: input.startsOn, endsOn: input.endsOn, reason: input.reason.trim(), sourceAuthorityId: input.sourceAuthorityId ?? null, parentDelegationId: input.parentDelegationId ?? null,
        // Off unless someone deliberately allows it.
        allowSubdelegation: input.allowSubdelegation === true, documentReference: input.documentReference?.trim() || null, leaveRequestId: input.leaveRequestId ?? null, authorisedByUserId: actor.userId, createdByUserId: actor.userId,
      },
    });
    await audit(tx, actor, { action: "GRANT", entityType: "TemporaryAuthority", entityId: row.id, description: `${row.reference}: ${to.name} may sign for ${from.name} from ${formatDisplayDate(row.startsOn)} to ${formatDisplayDate(input.endsOn)}. Signing only; no change to position, duties, reporting or pay.`, after: row });
    await enqueue(tx, actor.organizationId, [from.id, to.id].filter((id) => id !== actor.userId).map((id) => ({
      eventKey: `cover:${row.id}:granted:${id}`, topic: "COVERAGE_CHANGED" as const, title: id === to.id ? `You can sign for ${from.name}` : `${to.name} will sign for you`,
      message: `${row.reference}, ${formatDisplayDate(row.startsOn)} to ${formatDisplayDate(input.endsOn)}. This is signing authority only. Positions, duties, reporting lines and pay do not change.`,
      actionUrl: "/governance/authority", relatedType: "TemporaryAuthority", relatedId: row.id, userIds: [id],
    })));
    const away = isAway(org, to.employeeId, input.startsOn) || org.absences.some((a) => a.employeeId === to.employeeId && a.from <= input.endsOn && a.to >= input.startsOn);
    return { ok: true as const, message: `${row.reference} is arranged.${away ? ` Note: ${to.name} is away for part of this time.` : ""}`, reference: row.reference!, coverId: row.id };
  });
  if (result.ok) await deliverSoon(actor.organizationId);
  return result;
}

/** Cover may never be wider than the authority it draws on. */
export function beyondSource(org: OrgSnapshot, input: CoverInput): string | null {
  const within = (wide: string[], narrow: string[], any: string) => wide.includes(any) || narrow.every((t) => contextChain(org.contexts, t).some((c) => wide.includes(c)));
  const limit = (mine: number | null | undefined, source: number | null) => source == null || (mine != null && mine <= source);
  if (input.parentDelegationId) {
    const parent = org.coverages.find((c) => c.id === input.parentDelegationId && !c.revokedAt);
    if (!parent || parent.toUserId !== input.fromUserId) return "That temporary authority is not held by this officer.";
    if (!parent.allowSubdelegation || parent.parentDelegationId) return "This temporary authority may not be passed on.";
    if (input.startsOn < parent.startsOn || (parent.endsOn && input.endsOn > parent.endsOn)) return "It cannot run longer than the temporary authority it comes from.";
    if ((parent.actions.length && input.actions.some((a) => !parent.actions.includes(a))) || (parent.requestTypes.length && !within(parent.requestTypes, input.requestTypes, "*")) || !limit(input.maxDays, parent.maxDays) || !limit(input.maxAmount, parent.maxAmount)) return "It cannot be wider than the temporary authority it comes from.";
    return null;
  }
  if (input.sourceAuthorityId) {
    const source = authoritiesOf(org, input.fromUserId, input.startsOn).find((a) => a.id === input.sourceAuthorityId && !a.revokedAt);
    if (!source) return "The officer does not hold that signing authority.";
    if (!inDates(input.startsOn, source.effectiveFrom, source.effectiveTo) || !inDates(input.endsOn, source.effectiveFrom, source.effectiveTo)) return `It cannot run outside the dates of ${source.reference}.`;
    if (input.actions.some((a) => !source.actions.includes(a)) || !within(source.requestTypes, input.requestTypes, "*") || !limit(input.maxDays, source.maxDays) || !limit(input.maxAmount, source.maxAmount)) return `It cannot be wider than ${source.reference}.`;
    return null;
  }
  return org.policy.requireExplicitAuthority ? "Choose which of the officer's signing authorities this covers." : null;
}

/** End cover now, or bring its last day forward. Never later: that needs a new one. */
export async function endCover(actor: Actor, input: { id: string; reason: string; lastDay?: Date | null }, isAuthorityAdministrator: boolean): Promise<Result> {
  if (!input.reason.trim()) return refuse("Give a reason.");
  const result = await changing(actor.organizationId, async (tx) => {
    const org = await loadOrgSnapshot(actor.organizationId, { db: tx });
    const row = await tx.workflowDelegation.findFirst({ where: { id: input.id, organizationId: actor.organizationId, kind: "DELEGATION", revokedAt: null } });
    if (!row) return refuse("That temporary authority has already ended.");
    if (actor.userId !== row.fromUserId && actor.userId !== row.authorisedByUserId && mayAuthoriseCover(org, actor.userId, isAuthorityAdministrator, row.fromUserId, null)) return refuse("You cannot end this temporary authority.");
    if (input.lastDay && (input.lastDay < row.startsOn || input.lastDay < today() || (row.endsOn && input.lastDay > row.endsOn))) return refuse("The new last day must be between today and the current last day.");
    await endCoverIn(tx, actor, row.id, input.reason.trim(), input.lastDay ?? null);
    return { ok: true as const, message: input.lastDay ? "The last day was brought forward." : "Ended. Waiting requests are being checked again." };
  });
  if (result.ok) await deliverSoon(actor.organizationId);
  return result;
}

export async function endCoverIn(tx: Tx, actor: Actor, id: string, reason: string, lastDay: Date | null): Promise<void> {
  const before = await tx.workflowDelegation.findUniqueOrThrow({ where: { id } });
  await tx.workflowDelegation.update({ where: { id }, data: lastDay ? { endsOn: lastDay } : { revokedAt: new Date(), revokedByUserId: actor.userId, revokeReason: reason } });
  await audit(tx, actor, { action: lastDay ? "SHORTEN" : "REVOKE", entityType: "TemporaryAuthority", entityId: id, description: `${before.reference ?? "Temporary authority"} ${lastDay ? `now ends on ${formatDisplayDate(lastDay)}` : "was ended"}. ${reason}`, before: { endsOn: before.endsOn }, after: { endsOn: lastDay ?? before.endsOn, revoked: !lastDay, reason } });
  await enqueue(tx, actor.organizationId, [before.fromUserId, before.toUserId].map((userId) => ({
    eventKey: `cover:${id}:${lastDay ? `short:${dayNumber(lastDay)}` : "ended"}:${userId}`, topic: "COVERAGE_CHANGED" as const, title: lastDay ? "Temporary signing authority shortened" : "Temporary signing authority ended",
    message: `${before.reference ?? "The temporary authority"} ${lastDay ? `now ends on ${formatDisplayDate(lastDay)}` : "has ended"}. ${reason}`, actionUrl: "/governance/authority", relatedType: "TemporaryAuthority", relatedId: id, userIds: [userId],
  })));
}

