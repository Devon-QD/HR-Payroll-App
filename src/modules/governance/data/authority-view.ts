/** Plain data for the authority page and the rule lists. */
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import type { GovernanceViewer } from "@/src/modules/governance/data/access";
import { isoDay } from "@/src/modules/governance/data/workspace";
import { authoritiesOf } from "@/src/modules/governance/lib/authority";
import { dayFrom, dayNumber, type OrgSnapshot } from "@/src/modules/governance/lib/model";
import { describeScope } from "@/src/modules/governance/lib/rules";
import { mayAuthoriseCover } from "@/src/modules/governance/services/authority-setup";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";

const seatName = (org: OrgSnapshot, id: string | null) => { const p = org.positions.get(id ?? ""); return p ? `${p.title}${p.code ? ` (${p.code})` : ""}` : "Unknown position"; };

export async function listRules(organizationId: string, kind: "RELATIONSHIP" | "WORKFLOW", loaded?: OrgSnapshot) {
  const [org, templates, classes] = await Promise.all([loaded ?? loadOrgSnapshot(organizationId), prisma.workflowTemplate.findMany({ where: { organizationId }, select: { id: true, name: true } }), prisma.jobClassification.findMany({ where: { organizationId }, select: { id: true, name: true } })]);
  const today = dayFrom(dayNumber(new Date()));
  return org.rules.filter((r) => r.kind === kind && (!r.effectiveTo || r.effectiveTo >= today)).map((r) => ({
    id: r.id, contextCode: r.contextCode, context: org.contexts.get(r.contextCode)?.name ?? r.contextCode,
    scope: r.scopeType === "CLASSIFICATION" ? (classes.find((c) => c.id === r.scopeId)?.name ?? "a classification") : describeScope(org, r.scopeType, r.scopeId),
    target: r.templateId ? (templates.find((t) => t.id === r.templateId)?.name ?? "Unknown workflow") : r.targetUserId ? (org.users.get(r.targetUserId)?.name ?? "Unknown user") : seatName(org, r.targetPositionId),
    templateId: r.templateId, mandatory: r.isMandatory, from: formatDisplayDate(r.effectiveFrom), to: r.effectiveTo ? formatDisplayDate(r.effectiveTo) : null, reason: r.reason ?? null,
  })).sort((a, b) => a.context.localeCompare(b.context) || a.scope.localeCompare(b.scope));
}

export type AuthorityRow = { id: string; reference: string; name: string; holder: string; holderType: string; holderId: string; actions: string[]; requestTypes: string[]; scope: string; scopeType: string; scopeId: string | null; maxDays: number | null; maxAmount: number | null; canDelegate: boolean; from: string; to: string | null; ended: string | null };
export type CoverRow = { id: string; reference: string | null; officer: string; officerUserId: string; substitute: string; substituteUserId: string; actions: string[]; requestTypes: string[]; scope: string; from: string; to: string | null; state: "Active" | "Upcoming" | "Ended"; reason: string | null; authorisedBy: string | null; endedReason: string | null; canEnd: boolean; allowSubdelegation: boolean };
export type CoverNeed = { id: string; officer: string; officerUserId: string; leaveRequestId: string | null; from: string; to: string; status: string; duties: { requestType: string; stageName: string; people: number }[]; /** What cover has to reach, as codes. */ actions: string[]; requestTypes: string[]; periods: { from: string; to: string; held: number; by: { name: string; capacity: string }[] }[]; conflicts: string[]; suggestion: { userId: string; name: string; why: string } | null; resolvedBy: string | null; resolutionNote: string | null; canArrange: boolean };
/** Someone acting in a position now or soon, and what they were given to sign. */
export type ActingRow = { id: string; person: string; position: string; href: string; from: string; to: string | null; upcoming: boolean; hasAccount: boolean; own: boolean; signs: { id: string; reference: string; name: string }[] };
export type AuthorityView = {
  acting: ActingRow[];
  authorities: AuthorityRow[]; covers: CoverRow[]; needs: CoverNeed[];
  /** Switched-off groups too: they stay listed so they can be switched back on. */
  groups: { id: string; name: string; description: string | null; isActive: boolean; members: { positionId: string | null; userId: string | null; isChair: boolean; name: string }[] }[];
  users: { id: string; name: string; title: string | null }[];
  /** userId -> authorities they hold now, to draw cover from. */
  held: Record<string, { id: string; reference: string; name: string; actions: string[]; requestTypes: string[]; maxDays: number | null; maxAmount: number | null; from: string; to: string | null }[]>;
  positions: { id: string; name: string }[]; departments: { id: string; name: string }[]; locations: { id: string; name: string }[]; people: { id: string; name: string }[];
  contexts: { code: string; name: string }[]; requireExplicitAuthority: boolean;
};

/** Everything for administrators; only their own part for everyone else. */
export async function loadAuthorityView(viewer: GovernanceViewer): Promise<AuthorityView> {
  const { organizationId } = viewer;
  const [org, policy, needs, groupText, rows] = await Promise.all([
    loadOrgSnapshot(organizationId, { history: true }),
    getGovernancePolicy(organizationId),
    prisma.authorityCoverageRequirement.findMany({ where: { organizationId, status: { not: "CANCELLED" }, endsOn: { gte: dayFrom(dayNumber(new Date())) } }, orderBy: { startsOn: "asc" } }),
    prisma.authorityGroup.findMany({ where: { organizationId }, include: { members: { where: { endedAt: null } } }, orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.workflowDelegation.findMany({ where: { organizationId, kind: "DELEGATION" }, select: { id: true, authorisedByUserId: true, createdByUserId: true, revokeReason: true } }),
  ]);
  const today = dayFrom(dayNumber(new Date()));
  const live: OrgSnapshot = { ...org, authorities: org.authorities.filter((a) => !a.revokedAt && (!a.effectiveTo || a.effectiveTo >= today)), coverages: org.coverages.filter((c) => !c.revokedAt), rules: org.rules.filter((r) => !r.endedAt) };
  const user = (id: string | null | undefined) => org.users.get(id ?? "")?.name ?? null;
  const may = (officer: string) => mayAuthoriseCover(live, viewer.userId, viewer.canManageAuthority, officer, null) == null;
  const mine = (id: string) => viewer.canView || id === viewer.userId || may(id);
  const covers = org.coverages.filter((c) => c.kind === "DELEGATION" && (mine(c.fromUserId) || c.toUserId === viewer.userId)).map((c): CoverRow => {
    const row = rows.find((r) => r.id === c.id);
    const state = c.revokedAt || (c.endsOn && c.endsOn < today) ? "Ended" : c.startsOn > today ? "Upcoming" : "Active";
    return { id: c.id, reference: c.reference, officer: user(c.fromUserId) ?? "Unknown user", officerUserId: c.fromUserId, substitute: user(c.toUserId) ?? "Unknown user", substituteUserId: c.toUserId, actions: c.actions, requestTypes: c.requestTypes, scope: describeScope(org, c.scopeType ?? "ORGANIZATION", c.scopeId), from: isoDay(c.startsOn)!, to: isoDay(c.endsOn), state, reason: c.reason, authorisedBy: user(row?.authorisedByUserId ?? row?.createdByUserId), endedReason: row?.revokeReason ?? null, canEnd: state !== "Ended" && (c.fromUserId === viewer.userId || row?.authorisedByUserId === viewer.userId || may(c.fromUserId)), allowSubdelegation: c.allowSubdelegation };
  });
  const appointment = (id: string) => org.acting.find((a) => a.id === id);
  const actingName = (id: string) => { const a = appointment(id); return a ? `${org.employees.get(a.employeeId)?.name ?? "Someone who left"}, acting ${org.positions.get(a.positionId)?.title ?? "in a position"}` : "An acting appointment that was removed"; };
  const lastDay = (a: OrgSnapshot["authorities"][number]) => a.effectiveTo ?? (a.holderType === "ACTING" ? (appointment(a.holderId)?.to ?? (appointment(a.holderId) ? null : a.effectiveFrom)) : null);
  return {
    acting: !viewer.canView ? [] : org.acting.filter((a) => (!a.to || a.to >= today) && org.employees.has(a.employeeId)).map((a): ActingRow => {
      const who = org.employees.get(a.employeeId)!;
      return { id: a.id, person: who.name, position: org.positions.get(a.positionId)?.title ?? "Unknown position", href: `/people/employees/${a.employeeId}/job-changes/${a.id}`, from: isoDay(a.from)!, to: isoDay(a.to), upcoming: a.from > today, hasAccount: who.userId != null, own: who.userId === viewer.userId, signs: live.authorities.filter((x) => x.holderType === "ACTING" && x.holderId === a.id).map((x) => ({ id: x.id, reference: x.reference, name: x.name })) };
    }).sort((a, b) => a.from.localeCompare(b.from) || a.person.localeCompare(b.person)),
    authorities: !viewer.canView ? [] : org.authorities.map((a) => ({ id: a.id, reference: a.reference, name: a.name, holderType: a.holderType, holderId: a.holderId, holder: a.holderType === "POSITION" ? seatName(org, a.holderId) : a.holderType === "USER" ? (user(a.holderId) ?? "Unknown user") : a.holderType === "ACTING" ? actingName(a.holderId) : (org.groups.get(a.holderId)?.name ?? "Unknown group"), actions: a.actions, requestTypes: a.requestTypes, scope: describeScope(org, a.scopeType, a.scopeId), scopeType: a.scopeType, scopeId: a.scopeId, maxDays: a.maxDays, maxAmount: a.maxAmount, canDelegate: a.canDelegate, from: isoDay(a.effectiveFrom)!, to: isoDay(lastDay(a)), ended: a.revokedAt || (lastDay(a) && lastDay(a)! < today) ? isoDay(a.revokedAt ?? lastDay(a)) : null })),
    covers,
    needs: needs.filter((n) => mine(n.officerUserId) || n.requestedUserIds.includes(viewer.userId)).map((n) => {
      const a = n.assessment as unknown as { duties?: { requestType: string; stageName: string; action?: string; people: number }[]; periods?: CoverNeed["periods"]; conflicts?: string[]; suggestion?: CoverNeed["suggestion"] };
      return { id: n.id, officer: user(n.officerUserId) ?? "Unknown user", officerUserId: n.officerUserId, leaveRequestId: n.leaveRequestId, from: isoDay(n.startsOn)!, to: isoDay(n.endsOn)!, status: n.status, actions: [...new Set((a.duties ?? []).flatMap((d) => d.action ?? []))], requestTypes: [...new Set((a.duties ?? []).map((d) => d.requestType))], duties: (a.duties ?? []).map((d) => ({ ...d, requestType: org.contexts.get(d.requestType)?.name ?? d.requestType })), periods: a.periods ?? [], conflicts: a.conflicts ?? [], suggestion: a.suggestion ?? null, resolvedBy: user(n.resolvedByUserId), resolutionNote: n.resolutionNote, canArrange: n.officerUserId !== viewer.userId && may(n.officerUserId) };
    }),
    groups: !viewer.canView ? [] : groupText.map((g) => ({ id: g.id, name: g.name, description: g.description, isActive: g.isActive, members: g.members.map((m) => ({ positionId: m.positionId, userId: m.userId, isChair: m.isChair, name: m.positionId ? seatName(org, m.positionId) : (user(m.userId) ?? "Unknown user") })) })),
    users: [...org.users.values()].filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name, title: org.positions.get(org.employees.get(u.employeeId ?? "")?.positionId ?? "")?.title ?? null })).sort((a, b) => a.name.localeCompare(b.name)),
    held: Object.fromEntries([...org.users.keys()].filter(mine).map((id) => [id, authoritiesOf(live, id, today).map((a) => ({ id: a.id, reference: a.reference, name: a.name, actions: a.actions, requestTypes: a.requestTypes, maxDays: a.maxDays, maxAmount: a.maxAmount, from: isoDay(a.effectiveFrom)!, to: isoDay(a.effectiveTo) }))])),
    positions: [...org.positions.values()].filter((p) => p.isActive).map((p) => ({ id: p.id, name: seatName(org, p.id) })).sort((a, b) => a.name.localeCompare(b.name)),
    departments: [...org.departments.values()].map((d) => ({ id: d.id, name: d.name })), locations: [...org.locations.values()].map((l) => ({ id: l.id, name: l.name })),
    people: [...org.employees.values()].filter((e) => !e.isBoard).map((e) => ({ id: e.id, name: e.name })).sort((a, b) => a.name.localeCompare(b.name)),
    contexts: [...org.contexts.values()].filter((c) => c.code !== "conflict_of_interest" && c.leaveType?.isActive !== false).map((c) => ({ code: c.code, name: c.name })),
    requireExplicitAuthority: policy.requireExplicitAuthority,
  };
}
