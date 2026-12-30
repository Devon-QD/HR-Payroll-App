"use server";

/**
 * Every change the governance pages can make. The chart and the tables call
 * the same actions, and each checks the permission again before its service.
 */
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { updatePositionReporting } from "@/src/modules/hr/actions/update-position-reporting";
import { getGovernanceViewer } from "@/src/modules/governance/data/access";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { isCategory } from "@/src/modules/governance/lib/library";
import { DUPLICATE_POLICIES, FALLBACK_STEPS, PENDING_POLICIES, SCOPE_TYPES, TOP_MANAGERS, type GovernancePolicy, type ScopeType, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import * as setup from "@/src/modules/governance/services/authority-setup";
import { parseNoticeSettings, type NoticeSettings } from "@/src/modules/governance/lib/notices";
import { getNoticeSettings, saveNoticeSettings } from "@/src/modules/governance/services/notices";
import { recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { previewImpact, previewPublish, type PublishImpact, routesFor, rulesRefusal, simulateRequest, type Impact, type ProposedChange, type RouteSummary, type RouteView } from "@/src/modules/governance/services/impact";
import { refreshLeaveCover } from "@/src/modules/governance/services/leave-checks";
import { getGovernancePolicy, parseGovernancePolicy, saveGovernancePolicy } from "@/src/modules/governance/services/policy";
import { audit, changing, refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import * as structure from "@/src/modules/governance/services/structure-setup";
import * as templates from "@/src/modules/governance/services/templates";
import * as review from "@/src/modules/governance/services/workflow-review";

const text = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 500) : []);
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00.000Z`) : null);
const amount = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

async function actorFor(...permissions: string[]): Promise<{ ok: true; actor: Actor } | { ok: false; message: string }> {
  const gate = await requireActor(...permissions);
  if (!gate.ok) return refuse(gate.message);
  return { ok: true, actor: { userId: gate.actor.userId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() } };
}

/** The structure changed: waiting requests and signing cover are checked again. */
async function settle(organizationId: string, reason: string) {
  await recheckOpenWorkflows({ organizationId, reason });
  await refreshLeaveCover();
  revalidatePath("/governance", "layout");
  revalidatePath("/settings/approvals", "layout");
  revalidatePath("/people/structure");
  revalidatePath("/people/leave/approvals");
}

// ---------------------------------------------------------------- relationships and chart

export type RuleChange = { contextCode: string; scopeType: ScopeType; scopeIds: (string | null)[]; targetPositionId: string | null; targetUserId: string | null; mandatory: boolean; from: string; to: string | null; reason: string };

export async function saveRelationships(input: RuleChange): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const from = day(input.from);
  if (!from || !SCOPE_TYPES.includes(input.scopeType) || !Array.isArray(input.scopeIds)) return refuse("Check the dates and who it applies to.");
  const to = input.to ? day(input.to) : null;
  if (input.to && !to) return refuse("Check the last day.");
  const result = await setup.setRules(gate.actor, input.scopeIds.slice(0, 501).map((scopeId) => ({ kind: "RELATIONSHIP" as const, contextCode: text(input.contextCode), scopeType: input.scopeType, scopeId, targetPositionId: input.targetPositionId || null, targetUserId: input.targetUserId || null, isMandatory: input.mandatory === true, effectiveFrom: from, effectiveTo: to, reason: text(input.reason) })));
  if (result.ok) await settle(gate.actor.organizationId, "A reporting or approval relationship changed.");
  return result;
}

/** Give people the same exceptions another person has. */
export async function copyRelationships(input: { fromEmployeeId: string; toEmployeeIds: string[]; from: string }): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const from = day(input.from);
  if (!from) return refuse("Check the date.");
  const org = await loadOrgSnapshot(gate.actor.organizationId);
  const rules = org.rules.filter((r) => r.kind === "RELATIONSHIP" && r.scopeType === "EMPLOYEE" && r.scopeId === input.fromEmployeeId && (!r.effectiveTo || r.effectiveTo >= from));
  if (!rules.length) return refuse("That person has no exceptions of their own to copy.");
  const targets = list(input.toEmployeeIds).filter((id) => id !== input.fromEmployeeId);
  const result = await setup.setRules(gate.actor, targets.flatMap((scopeId) => rules.map((r) => ({ kind: "RELATIONSHIP" as const, contextCode: r.contextCode, scopeType: "EMPLOYEE" as const, scopeId, targetPositionId: r.targetPositionId, targetUserId: r.targetUserId, isMandatory: r.isMandatory, effectiveFrom: from, effectiveTo: r.effectiveTo, reason: "Copied from another employee." }))));
  if (result.ok) await settle(gate.actor.organizationId, "A reporting or approval relationship changed.");
  return result;
}

export async function resetRelationships(ruleIds: string[]): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const rules = await prisma.governanceRule.findMany({ where: { id: { in: list(ruleIds) }, kind: "RELATIONSHIP", organizationId: gate.actor.organizationId }, select: { id: true } });
  const result = await setup.endRules(gate.actor, rules.map((r) => r.id));
  if (result.ok) await settle(gate.actor.organizationId, "A reporting or approval relationship changed.");
  return result;
}

export async function addRelationshipType(input: { name: string; parentCode: string | null; description: string }): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const result = await setup.addContextType(gate.actor, { name: text(input.name, 80), parentCode: input.parentCode || null, description: text(input.description) });
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

/** Types added here only: built-in types keep their names. */
export async function renameRelationshipType(input: { code: string; name: string; description?: string | null }): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const result = await setup.renameContextType(gate.actor, { code: text(input.code, 200), name: text(input.name, 80), description: input.description === undefined ? undefined : text(input.description) });
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

/** Only while no rule, type, authority or cover uses it. */
export async function deleteRelationshipType(code: string): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  const result = await setup.deleteContextType(gate.actor, text(code, 200));
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

/** Read only: what would change. Shown before any chart or matrix edit is saved. */
export async function reviewImpact(change: ProposedChange): Promise<Impact> {
  const gate = await actorFor("governance.manage", "people.manage");
  if (!gate.ok) return { error: gate.message, changes: [], people: 0, waiting: 0 };
  return previewImpact(gate.actor.organizationId, change);
}

/** The chart's reporting edit. Saved by the existing position action. */
export async function changeReportingLine(input: { positionId: string; reportsToPositionId: string | null; updatedAt: string }): Promise<Result> {
  const gate = await actorFor("people.manage");
  if (!gate.ok) return gate;
  const seat = await prisma.position.findFirst({ where: { id: text(input.positionId), department: { organizationId: gate.actor.organizationId } }, select: { id: true } });
  if (!seat) return refuse("We couldn't find this position. It may have been deleted — refresh the page.");
  const impact = await previewImpact(gate.actor.organizationId, { kind: "REPORTING", positionId: seat.id, reportsToPositionId: input.reportsToPositionId || null });
  if (impact.error) return refuse(impact.error);
  const form = new FormData();
  form.set("positionId", seat.id);
  form.set("updatedAt", text(input.updatedAt));
  form.set("reportsToPositionId", input.reportsToPositionId ?? "");
  const saved = await updatePositionReporting({ status: "idle", message: "" }, form);
  if (saved.status !== "success") return refuse(saved.message);
  await settle(gate.actor.organizationId, "The reporting line changed.");
  return { ok: true, message: "Reporting line changed." };
}

export async function previewRoute(input: { employeeId: string; requestType: string; days?: number | null; amount?: number | null; asOf?: string | null; facts?: Record<string, string | number | boolean | null>; graph?: WorkflowGraph | null }): Promise<RouteView> {
  const fail = (message: string): RouteView => ({ workflow: null, version: null, outcome: null, held: false, stages: [], message });
  const viewer = await getGovernanceViewer();
  if (!viewer.canView) return fail("You don't have access to see approval routes. Ask an administrator if you need it.");
  const graph = input.graph ? templates.parseGraph(input.graph) : null;
  if (input.graph && !graph) return fail("This approval route couldn't be read. Refresh the page and try again.");
  if (graph) {
    const problem = templates.checkGraph(graph, await loadOrgSnapshot(viewer.organizationId)).find((i) => i.level === "error");
    if (problem) return fail(problem.message);
  }
  const days = amount(input.days), money = amount(input.amount);
  return simulateRequest(viewer.organizationId, { employeeId: text(input.employeeId), requestType: text(input.requestType), days: days != null && Number.isFinite(days) ? days : null, amount: money != null && Number.isFinite(money) ? money : null, asOf: day(input.asOf), facts: input.facts, graph });
}

/** One kind of request for many people at once, from one reading. Read only. */
export async function checkRoutes(input: { employeeIds: string[]; requestType: string; days?: number | null; amount?: number | null; asOf?: string | null; facts?: Record<string, string | number | boolean | null> }): Promise<RouteSummary[]> {
  const viewer = await getGovernanceViewer();
  if (!viewer.canView) return [];
  const days = amount(input.days), money = amount(input.amount);
  // Everyone at once, so no cut-off at the usual list length.
  const ids = Array.isArray(input.employeeIds) ? [...new Set(input.employeeIds.filter((x) => typeof x === "string"))] : [];
  return routesFor(viewer.organizationId, ids, { requestType: text(input.requestType), days: days != null && Number.isFinite(days) ? days : null, amount: money != null && Number.isFinite(money) ? money : null, asOf: day(input.asOf), facts: input.facts });
}

// ---------------------------------------------------------------- signing authority

export async function saveAuthority(input: { name: string; holderType: "POSITION" | "USER" | "GROUP" | "ACTING"; holderId: string; actions: string[]; requestTypes: string[]; scopeType: string; scopeId: string | null; maxDays: number | null; maxAmount: number | null; canDelegate: boolean; from: string; to: string | null; reason: string }): Promise<Result> {
  const gate = await actorFor("governance.authority.manage");
  if (!gate.ok) return gate;
  const from = day(input.from);
  if (!from || !["POSITION", "USER", "GROUP", "ACTING"].includes(input.holderType)) return refuse("Check the dates and the holder.");
  const result = await setup.grantAuthority(gate.actor, { name: text(input.name, 120), holderType: input.holderType, holderId: text(input.holderId), actions: list(input.actions), requestTypes: list(input.requestTypes), scopeType: text(input.scopeType), scopeId: input.scopeId || null, maxDays: amount(input.maxDays), maxAmount: amount(input.maxAmount), canDelegate: input.canDelegate === true, effectiveFrom: from, effectiveTo: input.to ? day(input.to) : null, reason: text(input.reason) });
  if (result.ok) await settle(gate.actor.organizationId, "Signing authority changed.");
  return result;
}

export async function endAuthority(input: { id: string; reason: string }): Promise<Result> {
  const gate = await actorFor("governance.authority.manage");
  if (!gate.ok) return gate;
  const result = await setup.revokeAuthority(gate.actor, text(input.id), text(input.reason));
  if (result.ok) await settle(gate.actor.organizationId, "Signing authority changed.");
  return result;
}

/** Given in error: deleted as if never given (refused once it has been used). */
export async function removeAuthorityInError(input: { id: string; reason: string }): Promise<Result> {
  const gate = await actorFor("governance.authority.manage");
  if (!gate.ok) return gate;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  const result = await setup.deleteAuthorityInError(gate.actor, text(input.id), text(input.reason));
  if (result.ok) await settle(gate.actor.organizationId, "Signing authority changed.");
  return result;
}

export async function saveAuthorityGroup(input: { id: string | null; name: string; description: string; members: { positionId: string | null; userId: string | null; isChair: boolean }[] }): Promise<Result> {
  const gate = await actorFor("governance.authority.manage");
  if (!gate.ok) return gate;
  const result = await setup.saveGroup(gate.actor, { id: input.id, name: text(input.name, 120), description: text(input.description), members: (Array.isArray(input.members) ? input.members : []).slice(0, 100) });
  if (result.ok) await settle(gate.actor.organizationId, "An approval group changed.");
  return result;
}

export async function setAuthorityGroupActive(input: { id: string; active: boolean }): Promise<Result> {
  const gate = await actorFor("governance.authority.manage");
  if (!gate.ok) return gate;
  const result = await setup.setGroupActive(gate.actor, { id: text(input.id), active: input.active === true });
  if (result.ok) await settle(gate.actor.organizationId, "An approval group changed.");
  return result;
}

/** Only while no signing authority or workflow step uses it. */
export async function deleteAuthorityGroup(id: string): Promise<Result> {
  const gate = await actorFor("governance.authority.manage");
  if (!gate.ok) return gate;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  const result = await setup.deleteGroup(gate.actor, text(id));
  if (result.ok) await settle(gate.actor.organizationId, "An approval group was deleted.");
  return result;
}

/** Superiors may arrange cover too, so the service decides, not a permission. */
async function coverActor() {
  await assertSession();
  const viewer = await getGovernanceViewer();
  return { viewer, actor: { userId: viewer.userId, organizationId: viewer.organizationId, audit: await getAuditRequestMetadata() } satisfies Actor };
}

export async function arrangeCover(input: { fromUserId: string; toUserId: string; actions: string[]; requestTypes: string[]; scopeType: string; scopeId: string | null; maxDays: number | null; maxAmount: number | null; from: string; to: string; reason: string; sourceAuthorityId: string | null; parentDelegationId?: string | null; allowSubdelegation: boolean; documentReference: string; leaveRequestId: string | null }): Promise<Result> {
  const { viewer, actor } = await coverActor();
  const from = day(input.from), to = day(input.to);
  if (!from || !to) return refuse("Give the first and last day.");
  // A link to a leave request counts only when it is this officer's leave.
  const leave = input.leaveRequestId ? await prisma.leaveRequest.findFirst({ where: { id: input.leaveRequestId, organizationId: actor.organizationId, employee: { user: { id: text(input.fromUserId) } } }, select: { id: true } }) : null;
  const result = await setup.grantCover(actor, { fromUserId: text(input.fromUserId), toUserId: text(input.toUserId), actions: list(input.actions), requestTypes: list(input.requestTypes), scopeType: text(input.scopeType) || null, scopeId: input.scopeId || null, maxDays: amount(input.maxDays), maxAmount: amount(input.maxAmount), startsOn: from, endsOn: to, reason: text(input.reason), sourceAuthorityId: input.sourceAuthorityId || null, parentDelegationId: input.parentDelegationId || null, allowSubdelegation: input.allowSubdelegation === true, documentReference: text(input.documentReference, 120), leaveRequestId: leave?.id ?? null }, viewer.canManageAuthority);
  if (result.ok) await settle(actor.organizationId, "Temporary signing authority was arranged.");
  return result;
}

export async function stopCover(input: { id: string; reason: string; lastDay: string | null }): Promise<Result> {
  const { viewer, actor } = await coverActor();
  const result = await setup.endCover(actor, { id: text(input.id), reason: text(input.reason), lastDay: input.lastDay ? day(input.lastDay) : null }, viewer.canManageAuthority);
  if (result.ok) await settle(actor.organizationId, "Temporary signing authority ended.");
  return result;
}

/** Accept that an officer's requests go up the line while they are away. */
export async function acceptFallback(input: { id: string; note: string }): Promise<Result> {
  const { viewer, actor } = await coverActor();
  if (text(input.note).length < 3) return refuse("Give a reason.");
  const result = await changing(actor.organizationId, async (tx) => {
    const row = await tx.authorityCoverageRequirement.findFirst({ where: { id: text(input.id), organizationId: actor.organizationId, resolvedAt: null } });
    if (!row) return refuse("That request for cover is already settled.");
    const barred = row.officerUserId === viewer.userId ? "Someone else has to decide this." : setup.mayAuthoriseCover(await loadOrgSnapshot(actor.organizationId, { db: tx }), viewer.userId, viewer.canManageAuthority, row.officerUserId, null);
    if (barred) return refuse(barred);
    if (row.status === "OPEN") return refuse("Some requests would have nobody to sign them, so cover has to be arranged.");
    await tx.authorityCoverageRequirement.update({ where: { id: row.id }, data: { resolvedAt: new Date(), resolvedByUserId: viewer.userId, resolutionNote: text(input.note) } });
    await audit(tx, actor, { action: "ACCEPT_FALLBACK", entityType: "AuthorityCoverageRequirement", entityId: row.id, description: "Accepted that requests go up the line while an officer is away.", after: { note: text(input.note) } });
    return { ok: true as const, message: "Recorded. Requests will go to the next officer up." };
  });
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function saveGovernanceSettings(input: GovernancePolicy): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  if (!DUPLICATE_POLICIES.includes(input.duplicateOfficer) || !PENDING_POLICIES.includes(input.pendingOnChange) || !Array.isArray(input.fallback) || input.fallback.some((f) => !FALLBACK_STEPS.includes(f))) return refuse("Check the choices.");
  const { actor } = gate, top = parseGovernancePolicy(input).topDecider;
  if (top && top !== TOP_MANAGERS) {
    const org = await loadOrgSnapshot(actor.organizationId), user = org.users.get(top);
    if (!user?.isActive || org.employees.get(user.employeeId ?? "")?.isBoard) return refuse("Choose someone who can sign in to decide for the person at the top. Board members do not act on requests.");
  }
  const result = await changing(actor.organizationId, async (tx) => {
    const before = await getGovernancePolicy(actor.organizationId, tx);
    // The leave cover limits have their own page (saveLeaveAwayLimit), so they are never changed from here.
    const after = { ...parseGovernancePolicy(input), maxSimultaneousAbsences: before.maxSimultaneousAbsences, enforceStaffing: before.enforceStaffing };
    await saveGovernancePolicy(tx, actor.organizationId, after);
    await audit(tx, actor, { action: "UPDATE", entityType: "GovernancePolicy", entityId: actor.organizationId, description: "Changed the authority and approval policy.", before, after });
    return { ok: true as const, message: "Saved." };
  });
  await settle(actor.organizationId, "The approval policy changed.");
  return result;
}

export async function saveWorkflowNotices(input: NoticeSettings): Promise<Result> {
  const gate = await actorFor("governance.manage");
  if (!gate.ok) return gate;
  const { actor } = gate, after = parseNoticeSettings(input);
  if (after.warnHours !== input?.warnHours) return refuse("Warn between 1 and 240 hours before.");
  if (after.maxReminders !== (input.maxReminders ?? null)) return refuse("Allow between 1 and 50 reminders, or leave it empty for no limit.");
  const result = await changing(actor.organizationId, async (tx) => {
    const before = await getNoticeSettings(actor.organizationId, tx);
    await saveNoticeSettings(tx, actor.organizationId, after);
    await audit(tx, actor, { action: "UPDATE", entityType: "WorkflowNotices", entityId: actor.organizationId, description: "Changed which workflow notices are sent.", before, after });
    return { ok: true as const, message: "Saved." };
  });
  revalidatePath("/settings/approvals");
  return result;
}

// ---------------------------------------------------------------- structure

async function structureChange(run: (actor: Actor) => Promise<Result>): Promise<Result> {
  const gate = await actorFor("people.manage");
  if (!gate.ok) return gate;
  const result = await run(gate.actor);
  if (result.ok) await settle(gate.actor.organizationId, "The organisation structure changed.");
  return result;
}
export async function saveJobClassification(input: { id: string | null; code: string; name: string; grade: string; managementLevel: number | null }): Promise<Result> {
  return structureChange((actor) => structure.saveClassification(actor, { id: input.id, code: text(input.code, 30), name: text(input.name, 120), grade: text(input.grade, 60), managementLevel: amount(input.managementLevel) }));
}
export async function setJobClassificationActive(input: { id: string; active: boolean }): Promise<Result> {
  return structureChange((actor) => structure.setClassificationActive(actor, { id: text(input.id), active: input.active === true }));
}
/** Only while no position or rule uses it; otherwise switch it off. */
export async function deleteJobClassification(id: string): Promise<Result> {
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  return structureChange((actor) => structure.deleteClassification(actor, text(id)));
}
export async function setPositionDetails(input: { positionIds: string[]; classificationId?: string | null; locationId?: string | null }): Promise<Result> {
  return structureChange((actor) => structure.classifyPositions(actor, { positionIds: list(input.positionIds), classificationId: input.classificationId, locationId: input.locationId }));
}
export async function addExtraPosition(input: { employeeId: string; positionId: string; from: string; to: string | null }): Promise<Result> {
  const from = day(input.from);
  if (!from) return refuse("Give the first day.");
  return structureChange((actor) => structure.addSecondarySeat(actor, { employeeId: text(input.employeeId), positionId: text(input.positionId), startsOn: from, endsOn: input.to ? day(input.to) : null }));
}
export async function endExtraPosition(input: { employeeId: string; positionId: string }): Promise<Result> {
  return structureChange((actor) => structure.endSecondarySeat(actor, { employeeId: text(input.employeeId), positionId: text(input.positionId) }));
}

/** Added in error: removed as if never added (refused once it has been used). */
export async function removeExtraPosition(input: { employeeId: string; positionId: string; reason: string }): Promise<Result> {
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  return structureChange((actor) => structure.removeSecondarySeat(actor, { employeeId: text(input.employeeId), positionId: text(input.positionId), reason: text(input.reason) }));
}

// ---------------------------------------------------------------- Workflow Studio

const category = (v: unknown) => { const id = text(v, 40); return isCategory(id) ? id : undefined; };

export async function createWorkflow(input: { name: string; description: string; family: string; graph: WorkflowGraph }): Promise<Result<{ templateId?: string }>> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const graph = templates.parseGraph(input.graph);
  if (!graph) return refuse("This approval route couldn't be read. Refresh the page and try again.");
  const result = await templates.createTemplate(gate.actor, { name: text(input.name, 120), description: text(input.description), family: category(input.family) ?? "leave", graph });
  if (result.ok) revalidatePath("/governance/studio");
  return result;
}

export async function saveWorkflowDraft(input: { templateId: string; graph: WorkflowGraph; changeNote: string; expectedUpdatedAt: string | null }): Promise<Result<{ updatedAt?: string }>> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const graph = templates.parseGraph(input.graph);
  if (!graph) return refuse("This approval route couldn't be read. Refresh the page and try again.");
  const result = await templates.saveDraft(gate.actor, { templateId: text(input.templateId), graph, changeNote: text(input.changeNote), expectedUpdatedAt: input.expectedUpdatedAt });
  if (result.ok) revalidatePath(`/governance/studio/${text(input.templateId)}`);
  return result;
}

export async function renameWorkflow(input: { templateId: string; name: string; description: string; family?: string }): Promise<Result> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const result = await templates.renameTemplate(gate.actor, { templateId: text(input.templateId), name: text(input.name, 120), description: text(input.description), family: category(input.family) });
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function copyWorkflow(templateId: string): Promise<Result<{ templateId?: string }>> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const result = await templates.duplicateTemplate(gate.actor, text(templateId));
  if (result.ok) revalidatePath("/governance/studio", "layout");
  return result;
}

/** Put away, or bring back. */
export async function archiveWorkflow(input: { templateId: string; archive: boolean }): Promise<Result> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const templateId = text(input.templateId);
  const result = input.archive === true ? await templates.archiveTemplate(gate.actor, { templateId, mayPublish: (await getGovernanceViewer()).canPublish }) : await templates.restoreTemplate(gate.actor, templateId);
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

/** No revalidation here: it would redraw the deleted workflow's own page as "not found" before the browser leaves it. */
export async function deleteWorkflow(templateId: string): Promise<Result> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return refuse(deletion.message);
  const viewer = await getGovernanceViewer();
  return templates.deleteTemplate(gate.actor, { templateId: text(templateId), mayPublish: viewer.canPublish });
}

export async function checkWorkflow(graph: WorkflowGraph): Promise<{ level: "error" | "warning"; stageKey: string | null; message: string }[]> {
  const viewer = await getGovernanceViewer();
  const parsed = templates.parseGraph(graph);
  if (!viewer.canView || !parsed) return [{ level: "error", stageKey: null, message: "That workflow could not be checked." }];
  return templates.checkGraph(parsed, await loadOrgSnapshot(viewer.organizationId));
}

/** Who the draft would change. Read before publishing, sending or approving it. */
export async function reviewPublish(input: { templateId: string; graph: WorkflowGraph; on: string | null }): Promise<PublishImpact | { error: string }> {
  const viewer = await getGovernanceViewer();
  const graph = templates.parseGraph(input.graph);
  if (!viewer.canView || !graph) return { error: "What this changes could not be worked out." };
  return previewPublish(viewer.organizationId, text(input.templateId), graph, input.on ? day(input.on) : null);
}

/** What is saved as a version, never what the browser says it is. */
async function savedImpact(organizationId: string, templateId: string, status: "DRAFT" | "SUBMITTED", on: Date | null): Promise<PublishImpact | null> {
  const row = await prisma.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: templates.templateKey(templateId), status }, select: { config: true, effectiveFrom: true } });
  return row ? previewPublish(organizationId, templateId, row.config as unknown as WorkflowGraph, on ?? row.effectiveFrom) : null;
}

export async function submitWorkflow(input: { templateId: string; from: string | null; expectedUpdatedAt: string | null }): Promise<Result> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const { organizationId } = gate.actor, templateId = text(input.templateId), from = input.from ? day(input.from) : null;
  const impact = await savedImpact(organizationId, templateId, "DRAFT", from);
  if (impact?.refusal) return refuse(`Not sent. ${impact.refusal}`);
  const result = await review.submitDraft(gate.actor, { templateId, org: await loadOrgSnapshot(organizationId), effectiveFrom: from, expectedUpdatedAt: input.expectedUpdatedAt, impact });
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function decideWorkflow(input: { templateId: string; versionId: string; approve: boolean; note: string; seen: string }): Promise<Result> {
  const gate = await actorFor("governance.workflow.publish");
  if (!gate.ok) return gate;
  const { organizationId } = gate.actor;
  const impact = input.approve === true ? await savedImpact(organizationId, text(input.templateId), "SUBMITTED", null) : null;
  if (impact?.refusal) return refuse(`Not approved. ${impact.refusal} Decline it, so it can be corrected.`);
  const result = await review.decideVersion(gate.actor, { versionId: text(input.versionId), approve: input.approve === true, note: text(input.note, 1000), seen: text(input.seen), org: await loadOrgSnapshot(organizationId), impact });
  if (!result.ok) return result;
  if (input.approve === true) await settle(organizationId, "A workflow was published.");
  else revalidatePath("/governance", "layout");
  return result;
}

export async function takeBackWorkflow(versionId: string): Promise<Result> {
  const gate = await actorFor("governance.manage", "governance.workflow.publish");
  if (!gate.ok) return gate;
  const result = await review.takeBack(gate.actor, text(versionId));
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function publishWorkflow(input: { templateId: string; from: string | null; expectedUpdatedAt?: string | null }): Promise<Result> {
  const gate = await actorFor("governance.workflow.publish");
  if (!gate.ok) return gate;
  const { organizationId } = gate.actor, templateId = text(input.templateId), from = input.from ? day(input.from) : null;
  const impact = await savedImpact(organizationId, templateId, "DRAFT", from);
  if (impact?.refusal) return refuse(`Not published. ${impact.refusal}`);
  const result = await templates.publishDraft(gate.actor, { templateId, org: await loadOrgSnapshot(organizationId), effectiveFrom: from, expectedUpdatedAt: input.expectedUpdatedAt, impact });
  if (result.ok) await settle(gate.actor.organizationId, "A workflow was published.");
  return result;
}

export async function discardWorkflowVersion(versionId: string): Promise<Result> {
  const gate = await actorFor("governance.workflow.publish");
  if (!gate.ok) return gate;
  const result = await templates.discardVersion(gate.actor, text(versionId));
  if (result.ok) revalidatePath("/governance/studio", "layout");
  return result;
}

/** Which workflow a kind of request uses, for whom. */
export async function assignWorkflow(input: { templateId: string; contextCode: string; scopeType: ScopeType; scopeId: string | null; mandatory: boolean; from: string; to: string | null; reason: string }): Promise<Result> {
  const gate = await actorFor("governance.workflow.publish");
  if (!gate.ok) return gate;
  const from = day(input.from);
  if (!from || !SCOPE_TYPES.includes(input.scopeType)) return refuse("Check the date and who it applies to.");
  const next = { kind: "WORKFLOW" as const, contextCode: text(input.contextCode), scopeType: input.scopeType, scopeId: input.scopeId || null, targetPositionId: null, targetUserId: null, templateId: text(input.templateId), isMandatory: input.mandatory === true };
  const stopped = await rulesRefusal(gate.actor.organizationId, { kind: "RULES", rules: [next] });
  if (stopped) return refuse(`Not saved. ${stopped}`);
  const result = await setup.setRules(gate.actor, [{ ...next, effectiveFrom: from, effectiveTo: input.to ? day(input.to) : null, reason: text(input.reason) }]);
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function endWorkflowRule(ruleId: string): Promise<Result> {
  const gate = await actorFor("governance.workflow.publish");
  if (!gate.ok) return gate;
  const rule = await prisma.governanceRule.findFirst({ where: { id: text(ruleId), kind: "WORKFLOW", organizationId: gate.actor.organizationId }, select: { id: true } });
  const result = rule ? await setup.endRules(gate.actor, [rule.id]) : refuse("We couldn't find this rule. It may have been deleted — refresh the page.");
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}
