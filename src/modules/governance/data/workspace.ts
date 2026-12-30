/**
 * Plain data for the governance pages. The chart and the matrix read the same
 * object, worked out by the same resolvers live requests use.
 */
import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { lineHistorySince, scheduledChanges, withLinesOn } from "@/src/modules/governance/data/lines-on";
import { isAway } from "@/src/modules/governance/lib/authority";
import { dayFrom, dayNumber, inDates, type ContextType, type OrgSnapshot } from "@/src/modules/governance/lib/model";
import { describeScope, findRuleConflicts, resolveRelationship } from "@/src/modules/governance/lib/rules";

export const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export type WorkspacePerson = {
  id: string; name: string; number: string; userId: string | null; canSignIn: boolean; positionId: string | null; departmentId: string | null;
  isActing: boolean; isBoard: boolean; status: string; away: boolean; secondaryPositionIds: string[]; ownLine: boolean;
};
export type WorkspacePosition = {
  id: string; title: string; code: string | null; departmentId: string; reportsToPositionId: string | null; isActive: boolean; isGovernance: boolean;
  classificationId: string | null; managementLevel: number | null; locationId: string | null; holderIds: string[]; isHead: boolean; updatedAt: string;
};
export type MatrixCell = {
  status: "FOUND" | "NONE" | "CONFLICT";
  positionId: string | null; userId: string | null; label: string;
  source: "RULE" | "PERSON_SETTING" | "PERSON_LINE" | "POSITION_LINE" | null;
  inherited: boolean; mandatory: boolean; ruleId: string | null; why: string; from: string | null; to: string | null;
};
export type WorkspaceContext = ContextType;
export type Workspace = {
  asOf: string;
  people: WorkspacePerson[];
  positions: WorkspacePosition[];
  departments: { id: string; name: string; parentId: string | null; managerPositionId: string | null; minimumOnDuty: number | null }[];
  locations: { id: string; name: string }[];
  /** Switched-off ones too (isActive false): pickers offer only the ones on. */
  classifications: { id: string; code: string; name: string; grade: string | null; managementLevel: number | null; isActive: boolean }[];
  contexts: WorkspaceContext[];
  /** Leave types without officers of their own. They follow their category until one is set. */
  moreContexts: WorkspaceContext[];
  /** Types added in this organisation (not built in): these can be renamed or deleted. */
  customTypes: { code: string; name: string; description: string | null; parentCode: string | null }[];
  /** matrix[employeeId][contextCode] */
  matrix: Record<string, Record<string, MatrixCell>>;
  coverages: { id: string; kind: string; reference: string | null; fromUserId: string; toUserId: string; from: string; to: string | null; live: boolean }[];
  groups: { id: string; name: string; isActive: boolean; members: { positionId: string | null; userId: string | null }[] }[];
  users: { id: string; name: string; employeeId: string | null }[];
  /** Agreed changes to come: which positions they move, and when. */
  planned: { id: string; title: string; on: string; positionIds: string[] }[];
  /** Acting appointments in force on this day. */
  acting: { employeeId: string; positionId: string; to: string | null }[];
  /** On an earlier date: the first day reporting history was kept. */
  linesSince: string | null;
  /** A second person approves reporting-line changes. */
  approveReportingChanges: boolean;
  problems: { kind: "CIRCLE" | "NOT_IN_USE" | "NO_LINE" | "RULES" | "NO_POSITION"; text: string; href: string | null }[];
};

const label = (org: OrgSnapshot, positionId: string | null, userId: string | null) => {
  if (userId) return org.users.get(userId)?.name ?? "Unknown user";
  const p = org.positions.get(positionId ?? "");
  if (!p) return "Not set";
  const holder = p.holderIds.map((h) => org.employees.get(h)?.name).find(Boolean);
  return holder ? `${holder}, ${p.title}` : `${p.title} (vacant)`;
};

export function matrixCell(org: OrgSnapshot, employeeId: string, contextCode: string, at: Date): MatrixCell {
  const r = resolveRelationship(org, { employeeId, contextCode, at });
  const empty = { positionId: null, userId: null, source: null, inherited: false, mandatory: false, ruleId: null, from: null, to: null };
  if (r.status !== "FOUND") return { ...empty, status: r.status, label: r.status === "CONFLICT" ? "Conflict" : "Not set", why: r.why };
  return { status: "FOUND", positionId: r.positionId, userId: r.userId, label: label(org, r.positionId, r.userId), source: r.source, inherited: r.inherited, mandatory: r.rule?.isMandatory ?? false, ruleId: r.rule?.id ?? null, why: r.why, from: isoDay(r.rule?.effectiveFrom), to: isoDay(r.rule?.effectiveTo) };
}

/** Structure problems that would stop requests being routed. */
export function findProblems(org: OrgSnapshot, at: Date): Workspace["problems"] {
  const out: Workspace["problems"] = [];
  const reported = new Set<string>();
  for (const p of org.positions.values()) {
    const seen: string[] = [];
    let current: string | null = p.id;
    while (current && !seen.includes(current)) { seen.push(current); current = org.positions.get(current)?.reportsToPositionId ?? null; }
    if (current && !reported.has(current)) { for (const id of seen) reported.add(id); out.push({ kind: "CIRCLE", text: `${p.title} is in a reporting circle.`, href: `/people/structure?view=positions&focus=${p.id}` }); }
    const boss = p.reportsToPositionId ? org.positions.get(p.reportsToPositionId) : null;
    if (p.isActive && boss && !boss.isActive) out.push({ kind: "NOT_IN_USE", text: `${p.title} reports to ${boss.title}, which is not in use.`, href: `/people/structure?focus=${p.id}` });
  }
  const tops = [...org.positions.values()].filter((p) => p.isActive && !p.isGovernance && !p.reportsToPositionId && p.holderIds.length);
  if (tops.length > 1) for (const p of tops.filter((t) => ![...org.positions.values()].some((x) => x.reportsToPositionId === t.id))) out.push({ kind: "NO_LINE", text: `${p.title} has no reporting line.`, href: `/people/structure?focus=${p.id}` });
  for (const rules of findRuleConflicts(org.rules.filter((r) => r.contextCode !== "conflict_of_interest"), at)) out.push({ kind: "RULES", text: `Two rules of the same strength for ${describeScope(org, rules[0]!.scopeType, rules[0]!.scopeId)} (${org.contexts.get(rules[0]!.contextCode)?.name ?? rules[0]!.contextCode}).`, href: "/settings/approvals?tab=exceptions" });
  for (const e of org.employees.values()) if (!e.isBoard && e.status === "ACTIVE" && !e.positionId) out.push({ kind: "NO_POSITION", text: `${e.name} has no position.`, href: `/people/employees/${e.id}` });
  return out;
}

export async function loadWorkspace(organizationId: string, asOf?: Date): Promise<Workspace> {
  const at = dayFrom(dayNumber(asOf ?? new Date()));
  const [loaded, classifications, minimums, stamps, customTypes, planned, linesSince] = await Promise.all([
    loadOrgSnapshot(organizationId, { asOf: at, history: asOf != null }),
    prisma.jobClassification.findMany({ where: { organizationId }, orderBy: [{ isActive: "desc" }, { managementLevel: "asc" }, { name: "asc" }] }),
    prisma.department.findMany({ where: { organizationId }, select: { id: true, minimumOnDuty: true } }),
    prisma.position.findMany({ where: { department: { organizationId } }, select: { id: true, updatedAt: true } }),
    prisma.relationshipType.findMany({ where: { organizationId, isSystem: false, isActive: true }, orderBy: { name: "asc" }, select: { code: true, name: true, description: true, parentCode: true } }),
    scheduledChanges(organizationId),
    asOf ? lineHistorySince() : null,
  ]);
  const org = asOf ? await withLinesOn(loaded, isoDay(at)!) : loaded;
  // Looking back: a rule ended later was still in force on that day.
  if (asOf) {
    org.rules = org.rules.filter((r) => !r.endedAt || dayNumber(r.endedAt) > dayNumber(at)).map((r) => ({ ...r, endedAt: null }));
    org.coverages = org.coverages.filter((c) => !c.revokedAt || dayNumber(c.revokedAt) > dayNumber(at)).map((c) => ({ ...c, revokedAt: null }));
  }
  const people = [...org.employees.values()].filter((e) => ["ACTIVE", "ON_LEAVE"].includes(e.status)).sort((a, b) => a.name.localeCompare(b.name));
  const heads = new Set([...org.departments.values()].flatMap((d) => d.managerPositionId ?? []));
  const matrix: Workspace["matrix"] = {};
  const named = new Set(org.rules.filter((r) => r.kind === "RELATIONSHIP" && !r.endedAt).map((r) => r.contextCode));
  const contexts = [...org.contexts.values()].filter((c) => !c.leaveType || named.has(c.code));
  for (const e of people) if (!e.isBoard) matrix[e.id] = Object.fromEntries(contexts.map((c) => [c.code, matrixCell(org, e.id, c.code, at)]));
  return {
    asOf: isoDay(at)!,
    people: people.map((e) => ({ id: e.id, name: e.name, number: e.number, userId: e.userId, canSignIn: e.userId != null && (org.users.get(e.userId)?.isActive ?? false), positionId: e.positionId, departmentId: e.departmentId, isActing: e.isActing, isBoard: e.isBoard, status: e.status, away: isAway(org, e.id, at), secondaryPositionIds: e.secondaryPositionIds, ownLine: e.reportsToPositionId != null })),
    positions: [...org.positions.values()].sort((a, b) => a.title.localeCompare(b.title) || (a.code ?? "").localeCompare(b.code ?? "")).map((p) => ({ id: p.id, title: p.title, code: p.code, departmentId: p.departmentId, reportsToPositionId: p.reportsToPositionId, isActive: p.isActive, isGovernance: p.isGovernance, classificationId: p.classificationId, managementLevel: p.managementLevel, locationId: p.locationId, holderIds: p.holderIds, isHead: heads.has(p.id), updatedAt: stamps.find((s) => s.id === p.id)?.updatedAt.toISOString() ?? "" })),
    departments: [...org.departments.values()].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ id: d.id, name: d.name, parentId: d.parentId, managerPositionId: d.managerPositionId ?? null, minimumOnDuty: minimums.find((m) => m.id === d.id)?.minimumOnDuty ?? null })),
    locations: [...org.locations.values()].map((l) => ({ id: l.id, name: l.name })),
    classifications: classifications.map((c) => ({ id: c.id, code: c.code, name: c.name, grade: c.grade, managementLevel: c.managementLevel, isActive: c.isActive })),
    contexts,
    moreContexts: [...org.contexts.values()].filter((c) => c.leaveType?.isActive && !named.has(c.code)),
    customTypes,
    matrix,
    coverages: org.coverages.map((c) => ({ id: c.id, kind: c.kind, reference: c.reference, fromUserId: c.fromUserId, toUserId: c.toUserId, from: isoDay(c.startsOn)!, to: isoDay(c.endsOn), live: !c.revokedAt && inDates(at, c.startsOn, c.endsOn) })),
    groups: [...org.groups.values()].map((g) => ({ id: g.id, name: g.name, isActive: g.isActive, members: g.members.filter((m) => !m.endedAt && inDates(at, m.from, m.to)).map((m) => ({ positionId: m.positionId, userId: m.userId })) })),
    users: [...org.users.values()].filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name, employeeId: u.employeeId })).sort((a, b) => a.name.localeCompare(b.name)),
    planned: planned.map((p) => ({ id: p.id, title: p.title, on: p.effectiveOn, positionIds: p.lines.map((l) => l.positionId) })),
    acting: org.acting.filter((a) => inDates(at, a.from, a.to)).map((a) => ({ employeeId: a.employeeId, positionId: a.positionId, to: isoDay(a.to) })),
    linesSince,
    approveReportingChanges: org.policy.approveReportingChanges,
    problems: findProblems(org, at),
  };
}
