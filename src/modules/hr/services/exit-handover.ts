/**
 * What is still in a leaver's name: what they approve, sign for and look
 * after, read from the module that owns each. HR can move what may be moved
 * here; the rest has its own rules, so it links to its own page. Every move
 * goes through the owning module's own service and permission.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { DEPARTMENT_ASSET_ROLE_LABELS } from "@/src/modules/assets/lib/department-tree";
import { CASES_PERMISSION } from "@/src/modules/cases/lib/case-rules";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { dayFrom, dayNumber, type OrgSnapshot } from "@/src/modules/governance/lib/model";
import { describeScope } from "@/src/modules/governance/lib/rules";
import { grantAuthority, revokeAuthority, saveGroup, setRules } from "@/src/modules/governance/services/authority-setup";
import { assignByHand, recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { compareRoutes } from "@/src/modules/governance/services/impact";
import { refreshLeaveCover } from "@/src/modules/governance/services/leave-checks";
import { loadPublished } from "@/src/modules/governance/services/templates";
import type { LifecycleActor, TaskResult } from "@/src/modules/hr/services/lifecycle-tasks";
import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

/** The plain client fits here too. Not a union: checking that takes gigabytes. */
type Db = Prisma.TransactionClient;

export const HANDOVER_KINDS = ["approvals", "rules", "authorities", "groups", "backups", "exceptions", "cases", "tasks", "assetRoles", "policies", "leave", "contracts", "appraisals", "probations", "expenses", "tickets", "letters", "registryApprovals", "registryActions", "confidential"] as const;
export type HandoverKind = (typeof HANDOVER_KINDS)[number];

type Spec = { label: string; href: string; link: string; /** Any one of these lets someone move it here. Null = only on its own page. */ permission: string[] | null };
const SPEC: Record<HandoverKind, Spec> = {
  approvals: { label: "Requests waiting for them", href: "/governance", link: "Organisation & Governance", permission: ["leave.manage"] },
  rules: { label: "Approval rules that name them", href: "/governance/relationships", link: "Relationships", permission: ["governance.manage"] },
  authorities: { label: "Signing authorities", href: "/governance/authority", link: "Signing authority", permission: ["governance.authority.manage"] },
  groups: { label: "Groups they sit on", href: "/governance/authority", link: "Signing authority", permission: ["governance.authority.manage"] },
  backups: { label: "People they are the backup approver for", href: "/people/structure", link: "Organization", permission: ["people.manage"] },
  exceptions: { label: "People they approve leave for by exception", href: "/people/leave/approvals", link: "Leave approvals", permission: ["leave.manage"] },
  cases: { label: "Joining and leaving cases they run", href: "/people/lifecycle", link: "People lifecycle", permission: ["people.manage"] },
  tasks: { label: "Joining and leaving tasks", href: "/people/lifecycle", link: "People lifecycle", permission: ["people.manage"] },
  assetRoles: { label: "Departments whose equipment they look after", href: "/assets/departments", link: "Asset departments", permission: null },
  policies: { label: "Policies they answer questions on", href: "/sign-off", link: "Policies", permission: null },
  leave: { label: "Leave waiting for them", href: "/people/leave/approvals", link: "Leave approvals", permission: null },
  contracts: { label: "Contracts waiting for them", href: "/contracts", link: "Contracts", permission: null },
  probations: { label: "Probations they review", href: "/people", link: "People", permission: ["people.manage"] },
  appraisals: { label: "Appraisals they supervise", href: "/appraisals", link: "Appraisals", permission: null },
  expenses: { label: "Expense claims waiting for them", href: "/expenses", link: "Expenses", permission: null },
  tickets: { label: "Help desk requests", href: "/messages", link: "Messages", permission: null },
  letters: { label: "Letters waiting for a reply", href: "/registry/correspondence", link: "Correspondence", permission: null },
  registryApprovals: { label: "Registry approvals waiting for them", href: "/registry/approvals", link: "Registry approvals", permission: null },
  registryActions: { label: "Registry actions", href: "/registry/actions", link: "Registry actions", permission: null },
  confidential: { label: "Confidential cases", href: "/cases", link: "Cases", permission: null },
};
/** Said in place of the names, to anyone who may not open those records. */
const PRIVATE: Partial<Record<HandoverKind, string>> = { confidential: CASES_PERMISSION };

export type HandoverItem = { id: string; label: string; detail: string | null };
export type HandoverGroup = Omit<Spec, "permission"> & { kind: HandoverKind; count: number; items: HandoverItem[]; canMove: boolean };

const OPEN = ["PENDING", "IN_PROGRESS", "BLOCKED"] as ("PENDING" | "IN_PROGRESS" | "BLOCKED")[];
export const LEAVE_OPEN = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] as ("SUBMITTED" | "AWAITING_ACKNOWLEDGEMENT" | "PENDING_APPROVAL" | "MANAGER_APPROVED")[];
const nameOf = (p: { firstName: string; lastName: string; preferredName?: string | null } | null | undefined) => (p ? `${p.preferredName?.trim() || p.firstName} ${p.lastName}`.trim() : "Someone");
const person = { select: { firstName: true, lastName: true, preferredName: true } } as const;

/** Everything in their name, whatever the viewer may see. */
async function loadAll(db: Db, organizationId: string, employeeId: string, org: OrgSnapshot, userId: string | null): Promise<Record<HandoverKind, HandoverItem[]>> {
  const none: never[] = [];
  const today = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  // A user id that nobody has: the same queries, no rows.
  const user = userId ?? "-";
  const [approvals, backups, exceptions, joining, leaving, joiningTasks, leavingTasks, assetRoles, policies, leaveSteps, leaveAcknowledgements, contracts, appraisals, expenses, tickets, letters, registrySteps, registryActions, confidential, probations] = await Promise.all([
    db.workflowTask.findMany({ where: { assigneeUserId: user, status: "PENDING", instance: { organizationId, engineVersion: 2, mode: { not: "SHADOW" }, status: { in: ["ACTIVE", "HELD"] } } }, select: { id: true, label: true, instance: { select: { subjectEmployeeId: true } } } }),
    db.workflowBackupApprover.findMany({ where: { organizationId, backupUserId: user, revokedAt: null }, select: { id: true, subjectEmployeeId: true } }),
    db.workflowApproverOverride.findMany({ where: { organizationId, approverUserId: user, revokedAt: null, OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] }, select: { id: true, subjectEmployeeId: true } }),
    db.employeeOnboardingCase.findMany({ where: { organizationId, ownerUserId: user, status: { in: ["OPEN", "READY"] }, employee: staffOnlyEmployeeWhere() }, select: { id: true, employee: person } }),
    db.employeeOffboardingCase.findMany({ where: { organizationId, ownerUserId: user, status: { in: ["OPEN", "CLEARED"] }, employee: staffOnlyEmployeeWhere() }, select: { id: true, employee: person } }),
    db.employeeOnboardingTask.findMany({ where: { assigneeUserId: user, status: { in: OPEN }, case: { organizationId, employeeId: { not: employeeId }, status: { in: ["OPEN", "READY"] }, employee: staffOnlyEmployeeWhere() } }, select: { id: true, label: true, case: { select: { employee: person } } } }),
    db.employeeOffboardingTask.findMany({ where: { assigneeUserId: user, status: { in: OPEN }, case: { organizationId, employeeId: { not: employeeId }, status: { in: ["OPEN", "CLEARED"] }, employee: staffOnlyEmployeeWhere() } }, select: { id: true, label: true, case: { select: { employee: person } } } }),
    db.departmentAssetRole.findMany({ where: { employeeId, endedAt: null, department: { organizationId }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date() } }] }, select: { id: true, role: true, department: { select: { name: true } } } }),
    db.policy.findMany({ where: { organizationId, contactUserId: user, status: "ACTIVE" }, select: { id: true, title: true } }),
    db.leaveApprovalStep.findMany({ where: { approverUserId: user, status: "PENDING", leaveRequest: { organizationId, status: { in: LEAVE_OPEN } } }, select: { id: true, leaveRequest: { select: { employee: person } } } }),
    db.leaveRequestAcknowledgement.findMany({ where: { acknowledgerUserId: user, status: "PENDING", leaveRequest: { organizationId, status: { in: LEAVE_OPEN } } }, select: { id: true, leaveRequest: { select: { employee: person } } } }),
    db.employmentContractApprovalStep.findMany({ where: { approverUserId: user, status: "PENDING", contract: { employee: { organizationId }, status: "PENDING_APPROVAL" } }, select: { id: true, contract: { select: { employee: person } } } }),
    db.performanceAppraisal.findMany({ where: { supervisorUserId: user, employee: { organizationId }, stage: { notIn: ["APPROVED", "CANCELLED"] } }, select: { id: true, employee: person } }),
    db.expenseClaim.findMany({ where: { organizationId, approverUserId: user, status: "SUBMITTED", deletedAt: null }, select: { id: true, claimNumber: true } }),
    db.helpDeskTicket.findMany({ where: { organizationId, assigneeUserId: user, deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } }, select: { id: true, number: true } }),
    db.registryCorrespondence.findMany({ where: { organizationId, assignedToUserId: user, responseRequired: true, respondedAt: null }, select: { recordId: true, counterpartOrganisation: true, counterpartName: true } }),
    db.registryApprovalStep.findMany({ where: { organizationId, assigneeUserId: user, status: { in: ["WAITING", "PENDING", "ACTIVE"] } }, select: { id: true, label: true } }),
    db.registryAction.findMany({ where: { organizationId, ownerUserId: user, status: { notIn: ["DONE", "COMPLETED", "CANCELLED"] } }, select: { id: true, title: true, dueDate: true } }),
    db.employeeCase.findMany({ where: { organizationId, handlerUserId: user, closedAt: null }, select: { id: true } }),
    db.probationPlan.findMany({ where: { organizationId, reviewerUserId: user, reviews: { some: { completedAt: null } }, contract: { isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere, employee: staffOnlyEmployeeWhere() } }, select: { id: true, contract: { select: { employee: person } } } }),
  ]);
  const who = (id: string | null) => org.employees.get(id ?? "")?.name ?? "Someone";
  const live = (to: Date | null) => to == null || to >= today;
  const item = (id: string, label: string, detail: string | null = null): HandoverItem => ({ id, label, detail });
  return {
    approvals: approvals.map((t) => item(t.id, who(t.instance.subjectEmployeeId), t.label)),
    rules: userId ? org.rules.filter((r) => r.kind === "RELATIONSHIP" && r.targetUserId === userId && live(r.effectiveTo)).map((r) => item(r.id, org.contexts.get(r.contextCode)?.name ?? r.contextCode, describeScope(org, r.scopeType, r.scopeId))) : none,
    authorities: userId ? org.authorities.filter((a) => a.holderType === "USER" && a.holderId === userId && live(a.effectiveTo)).map((a) => item(a.id, a.name, [a.reference, a.effectiveTo ? `until ${formatDisplayDate(a.effectiveTo)}` : null].filter(Boolean).join(", "))) : none,
    groups: userId ? [...org.groups.values()].filter((g) => g.isActive && g.members.some((m) => m.userId === userId && live(m.to))).map((g) => item(g.id, g.name)) : none,
    backups: backups.map((b) => item(b.id, who(b.subjectEmployeeId))),
    exceptions: exceptions.map((e) => item(e.id, who(e.subjectEmployeeId))),
    cases: [...joining.map((c) => item(c.id, nameOf(c.employee), "Joining")), ...leaving.map((c) => item(c.id, nameOf(c.employee), "Leaving"))],
    tasks: [...joiningTasks, ...leavingTasks].map((t) => item(t.id, t.label, nameOf(t.case.employee))),
    assetRoles: assetRoles.map((r) => item(r.id, r.department.name, DEPARTMENT_ASSET_ROLE_LABELS[r.role as keyof typeof DEPARTMENT_ASSET_ROLE_LABELS] ?? r.role)),
    policies: policies.map((p) => item(p.id, p.title)),
    leave: [...leaveSteps, ...leaveAcknowledgements].map((s) => item(s.id, nameOf(s.leaveRequest.employee))),
    contracts: contracts.map((s) => item(s.id, nameOf(s.contract.employee))),
    appraisals: appraisals.map((a) => item(a.id, nameOf(a.employee))),
    probations: probations.map((p) => item(p.id, nameOf(p.contract.employee))),
    expenses: expenses.map((c) => item(c.id, c.claimNumber)),
    tickets: tickets.map((t) => item(t.id, t.number)),
    letters: letters.map((l) => item(l.recordId, l.counterpartOrganisation ?? l.counterpartName ?? "A letter")),
    registryApprovals: registrySteps.map((s) => item(s.id, s.label)),
    registryActions: registryActions.map((a) => item(a.id, a.title, a.dueDate ? `due ${formatDisplayDate(a.dueDate)}` : null)),
    confidential: confidential.map((c) => item(c.id, "Confidential case")),
  };
}

const loginOf = (organizationId: string, employeeId: string) => prisma.user.findFirst({ where: { organizationId, employeeId }, select: { id: true } });

export type RouteChange = { employee: string; request: string; before: string; after: string; stuck: boolean };
export type Handover = {
  userId: string | null;
  total: number;
  groups: HandoverGroup[];
  /** People whose position answers to theirs. They answer to the position, so this is for information. */
  reports: { name: string; position: string }[];
  positionTitle: string | null;
  /** Leave requests that would go to someone else, or to nobody, once they are gone. */
  routes: RouteChange[];
};

/** The organisation as it will be once they have gone and nobody is in their seat. */
function without(org: OrgSnapshot, employeeId: string, userId: string | null): OrgSnapshot {
  const employees = new Map(org.employees), users = new Map(org.users);
  employees.delete(employeeId);
  const user = userId ? users.get(userId) : undefined;
  if (user) users.set(user.id, { ...user, isActive: false });
  return {
    ...org, employees, users,
    positions: new Map([...org.positions].map(([id, p]) => [id, { ...p, holderIds: p.holderIds.filter((h) => h !== employeeId) }])),
    capabilityHolders: new Map([...org.capabilityHolders].map(([code, ids]) => [code, ids.filter((id) => id !== userId)])),
  };
}

export async function getHandover(organizationId: string, employeeId: string, can: (permission: string) => boolean): Promise<Handover> {
  const [login, org, published] = await Promise.all([loginOf(organizationId, employeeId), loadOrgSnapshot(organizationId), loadPublished(organizationId)]);
  const userId = login?.id ?? null;
  const all = await loadAll(prisma, organizationId, employeeId, org, userId);
  const seats = new Set([org.employees.get(employeeId)?.positionId, ...(org.employees.get(employeeId)?.secondaryPositionIds ?? [])]);
  seats.delete(null);
  const reports = [...org.employees.values()].flatMap((e) => {
    const seat = org.positions.get(e.positionId ?? "");
    const to = e.reportsToPositionId ?? seat?.reportsToPositionId;
    return e.id !== employeeId && !e.isBoard && to && seats.has(to) ? [{ name: e.name, position: seat?.title ?? "" }] : [];
  });
  const routes = compareRoutes(org, without(org, employeeId, userId), published, dayFrom(dayNumber(new Date())))
    .filter((c) => c.employeeId !== employeeId)
    .map((c) => ({ employee: c.employee, request: c.requestType, before: c.before, after: c.after, stuck: c.worse }));
  return {
    userId, reports, routes, positionTitle: org.positions.get(org.employees.get(employeeId)?.positionId ?? "")?.title ?? null,
    total: Object.values(all).reduce((n, list) => n + list.length, 0),
    groups: HANDOVER_KINDS.filter((kind) => all[kind].length > 0).map((kind) => {
      const { permission, ...spec } = SPEC[kind];
      const hidden = PRIVATE[kind] != null && !can(PRIVATE[kind]!);
      return { ...spec, kind, count: all[kind].length, items: hidden ? [] : all[kind], canMove: permission != null && permission.some(can) };
    }),
  };
}

/** How much of each kind is in someone's name, leaving or not. */
export async function inTheirName(organizationId: string, employeeId: string): Promise<{ kind: HandoverKind; label: string; count: number }[]> {
  const [login, org] = await Promise.all([loginOf(organizationId, employeeId), loadOrgSnapshot(organizationId)]);
  const all = await loadAll(prisma, organizationId, employeeId, org, login?.id ?? null);
  return HANDOVER_KINDS.filter((kind) => all[kind].length > 0).map((kind) => ({ kind, label: SPEC[kind].label, count: all[kind].length }));
}

export async function countHandover(organizationId: string, employeeId: string): Promise<number> {
  const [login, org] = await Promise.all([loginOf(organizationId, employeeId), loadOrgSnapshot(organizationId)]);
  return Object.values(await loadAll(prisma, organizationId, employeeId, org, login?.id ?? null)).reduce((n, list) => n + list.length, 0);
}

export function handoverFact(employeeId: string, count: number): RequirementFact {
  return {
    key: "authority:handover", area: "AUTHORITY", label: "Approvals and responsibilities handed over",
    state: count > 0 ? "OUTSTANDING" : "MET", reason: count > 0 ? `${count} ${count === 1 ? "thing is" : "things are"} still in their name.` : null,
    gates: ["AREA"], waitingOn: "HR", href: `/people/employees/${employeeId}/lifecycle#handover`,
  };
}

export async function loadHandoverFacts(subject: LifecycleSubject): Promise<RequirementFact[]> {
  return subject.leaving ? [handoverFact(subject.employeeId, await countHandover(subject.organizationId, subject.employeeId))] : [];
}

/** Move some of one kind to another person. `can` is the permission check of whoever asks. */
export async function moveResponsibilities(
  actor: LifecycleActor,
  can: (permission: string) => boolean,
  input: { employeeId: string; kind: HandoverKind; itemIds: string[]; toUserId: string; reason: string },
): Promise<TaskResult> {
  const refuse = (message: string): TaskResult => ({ ok: false, message });
  const { organizationId } = actor;
  const spec = SPEC[input.kind];
  if (!spec?.permission) return refuse("This has to be changed on its own page.");
  if (!spec.permission.some(can)) return refuse("You don't have access to move these. Ask an administrator if you need it.");
  if (input.employeeId === actor.employeeId) return refuse("These are your own, so someone else has to move them.");
  if (input.reason.length < 5) return refuse("Give a short reason.");
  const leaver = await prisma.employee.findFirst({ where: { id: input.employeeId, organizationId, AND: staffOnlyEmployeeWhere() }, select: { id: true } });
  const login = leaver && (await loginOf(organizationId, leaver.id));
  if (!login) return refuse("That person was not found, or has no account.");
  const to = await prisma.user.findFirst({
    where: { id: input.toUserId, organizationId, isActive: true }, select: { id: true, firstName: true, lastName: true, employeeId: true, employee: { select: { workforceCategory: true, employmentStatus: true, offboardingCases: { where: { status: { in: ["OPEN", "CLEARED"] } }, select: { id: true }, take: 1 } } } },
  });
  if (!to || to.id === login.id || to.employee?.workforceCategory === "BOARD" || (to.employee && !["ACTIVE", "ON_LEAVE"].includes(to.employee.employmentStatus))) return refuse("Choose another current member of staff with an active login.");
  if (to.employee?.offboardingCases.length) return refuse(`${nameOf(to)} is leaving too. Choose someone else.`);

  const org = await loadOrgSnapshot(organizationId);
  const wanted = new Set(input.itemIds);
  const ids = (await loadAll(prisma, organizationId, leaver!.id, org, login.id))[input.kind].map((i) => i.id).filter((id) => wanted.has(id));
  if (ids.length === 0 || ids.length !== wanted.size) return refuse("Some of these have changed. Refresh to see what is left.");
  const today = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  const now = new Date();
  const done = (n: number) => ({ ok: true as const, message: `${n} moved to ${nameOf(to)}.` });

  switch (input.kind) {
    case "approvals": {
      let moved = 0;
      for (const taskId of ids) {
        const result = await assignByHand({ taskId, organizationId, toUserId: to.id, actorUserId: actor.userId, reason: input.reason });
        if (!result.ok) return refuse(moved ? `${moved} moved. The next one could not be: ${result.message}` : result.message);
        moved += 1;
      }
      return done(moved);
    }
    case "rules": {
      const rules = org.rules.filter((r) => ids.includes(r.id));
      if (rules.some((r) => r.contextCode === "conflict_of_interest")) return refuse("A conflict of interest belongs to one person, so it can't be moved. End it on the Relationships page.");
      if (rules.some((r) => r.scopeType === "EMPLOYEE" && r.scopeId === to.employeeId)) return refuse(`One of these is about ${nameOf(to)}, who can't approve for themself.`);
      const result = await setRules(actor, rules.map((r) => ({
        kind: r.kind, contextCode: r.contextCode, scopeType: r.scopeType, scopeId: r.scopeId, targetPositionId: null, targetUserId: to.id, isMandatory: r.isMandatory,
        effectiveFrom: r.effectiveFrom > today ? r.effectiveFrom : today, effectiveTo: r.effectiveTo, reason: input.reason,
      })));
      if (!result.ok) return result;
      await recheck(organizationId);
      return done(rules.length);
    }
    case "authorities": {
      const held = org.authorities.filter((a) => ids.includes(a.id));
      let moved = 0;
      for (const a of held) {
        const granted = await grantAuthority(actor, {
          name: a.name, holderType: "USER", holderId: to.id, actions: a.actions, requestTypes: a.requestTypes, scopeType: a.scopeType, scopeId: a.scopeId, maxDays: a.maxDays, maxAmount: a.maxAmount, canDelegate: a.canDelegate,
          effectiveFrom: a.effectiveFrom > today ? a.effectiveFrom : today, effectiveTo: a.effectiveTo, reason: input.reason,
        });
        const ended = granted.ok ? await revokeAuthority(actor, a.id, input.reason) : granted;
        if (!ended.ok) return refuse(moved ? `${moved} moved. ${a.reference} could not be: ${ended.message}` : ended.message);
        moved += 1;
      }
      await recheck(organizationId);
      return done(moved);
    }
    case "groups": {
      for (const id of ids) {
        const group = await prisma.authorityGroup.findFirstOrThrow({ where: { id, organizationId }, include: { members: { where: { endedAt: null } } } });
        if (to.id === actor.userId) return refuse("You can't put yourself in a group that signs. Ask another administrator.");
        const others = group.members.filter((m) => m.userId !== login.id && m.userId !== to.id);
        const was = group.members.find((m) => m.userId === login.id);
        const already = group.members.find((m) => m.userId === to.id);
        const result = await saveGroup(actor, { id, name: group.name, description: group.description, members: [...others.map((m) => ({ positionId: m.positionId, userId: m.userId, isChair: m.isChair })), { userId: to.id, isChair: Boolean(was?.isChair || already?.isChair) }] });
        if (!result.ok) return result;
      }
      await recheck(organizationId);
      return done(ids.length);
    }
    case "backups":
    case "exceptions": {
      const moved = await prisma.$transaction(async (tx) => {
        await lockAdvisoryXact(tx, "governance", organizationId);
        const ended = { revokedAt: now, revokedByUserId: actor.userId };
        const where = { id: { in: ids }, organizationId, revokedAt: null };
        const about: string[] = [];
        if (input.kind === "backups") {
          for (const row of await tx.workflowBackupApprover.findMany({ where: { ...where, backupUserId: login.id } })) {
            if (row.subjectEmployeeId === to.employeeId) return null;
            await tx.workflowBackupApprover.update({ where: { id: row.id }, data: ended });
            await tx.workflowBackupApprover.create({ data: { organizationId, subjectEmployeeId: row.subjectEmployeeId, backupUserId: to.id, workflowKey: row.workflowKey, createdByUserId: actor.userId } });
            about.push(row.subjectEmployeeId);
          }
        } else {
          for (const row of await tx.workflowApproverOverride.findMany({ where: { ...where, approverUserId: login.id } })) {
            if (row.subjectEmployeeId === to.employeeId) return null;
            const { id, createdAt: _created, revokedAt: _at, revokedByUserId: _by, ...rest } = row;
            await tx.workflowApproverOverride.update({ where: { id }, data: ended });
            await tx.workflowApproverOverride.create({ data: { ...rest, approverUserId: to.id, createdByUserId: actor.userId } });
            about.push(row.subjectEmployeeId);
          }
        }
        await log(tx, about.length, { subjectEmployeeIds: about });
        return about.length;
      });
      if (moved == null) return refuse(`One of these is about ${nameOf(to)}, who can't approve for themself.`);
      await recheck(organizationId);
      return done(moved);
    }
    case "probations": {
      const moved = await prisma.$transaction(async (tx) => {
        if (to.employeeId && (await tx.probationPlan.count({ where: { id: { in: ids }, employeeId: to.employeeId } }))) return null;
        const { count } = await tx.probationPlan.updateMany({ where: { id: { in: ids }, organizationId, reviewerUserId: login.id }, data: { reviewerUserId: to.id, updatedByUserId: actor.userId } });
        await log(tx, count, { ids });
        return count;
      });
      return moved == null ? refuse(`One of these is ${nameOf(to)}'s own probation.`) : done(moved);
    }
    case "cases":
    case "tasks": {
      const moved = await prisma.$transaction(async (tx) => {
        const cases = input.kind === "cases";
        const args = { where: { id: { in: ids }, ...(cases ? { organizationId, ownerUserId: login.id } : { case: { organizationId }, assigneeUserId: login.id }) }, data: cases ? { ownerUserId: to.id } : { assigneeUserId: to.id } };
        const counts = cases
          ? [await tx.employeeOnboardingCase.updateMany(args as Prisma.EmployeeOnboardingCaseUpdateManyArgs), await tx.employeeOffboardingCase.updateMany(args as Prisma.EmployeeOffboardingCaseUpdateManyArgs)]
          : [await tx.employeeOnboardingTask.updateMany(args as Prisma.EmployeeOnboardingTaskUpdateManyArgs), await tx.employeeOffboardingTask.updateMany(args as Prisma.EmployeeOffboardingTaskUpdateManyArgs)];
        const n = counts[0]!.count + counts[1]!.count;
        await log(tx, n, { ids });
        return n;
      });
      return done(moved);
    }
    default:
      return refuse("This has to be changed on its own page.");
  }

  function log(tx: Prisma.TransactionClient, n: number, what: Prisma.InputJsonObject) {
    return recordAuditEvent(tx, {
      userId: actor.userId, organizationId, moduleKey: "hr", action: "HAND_OVER", entityType: "Employee", entityId: input.employeeId,
      description: `${spec.label}: ${n} moved to ${nameOf(to)}. ${input.reason}`, oldValues: { userId: login!.id }, newValues: { userId: to!.id, ...what }, ...actor.audit,
    });
  }
}

async function recheck(organizationId: string) {
  await recheckOpenWorkflows({ organizationId, reason: "Responsibilities were handed over." });
  await refreshLeaveCover();
}
