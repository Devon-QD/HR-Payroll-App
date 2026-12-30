/**
 * Workflow templates and their versions. Drafts and versions are kept in
 * ApprovalPolicyVersion; publishing writes an immutable WorkflowDefinition.
 * A request keeps the definition it started with.
 */
import { createHash } from "node:crypto";

import type { ApprovalPolicyVersion, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { fieldsFor, appraisalKinds, leaveKinds } from "@/src/modules/governance/lib/contexts";
import { finalOutcome, testsOf, validateGraph, type GraphIssue } from "@/src/modules/governance/lib/graph";
import { resolveRule, subjectScope } from "@/src/modules/governance/lib/rules";
import { CONDITION_OPERATORS, dayFrom, dayNumber, FALLBACK_STEPS, STAGE_ACTIONS, type Condition, type Fact, type OrgSnapshot, type Stage, type StageSelector, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { copyName, shownVersion } from "@/src/modules/governance/lib/library";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { audit, changing, refuse, type Actor, type Result, type Tx } from "@/src/modules/governance/services/shared";
import { parseWorkflowEngineSettings, WORKFLOW_ENGINE_SETTING_CODE } from "@/src/modules/workflow/lib/workflow-engine-settings";

export const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
export const templateKey = (id: string) => `template:${id}`;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const hours = (v: unknown) => (v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(2160, Math.round(Number(v))) : null);

const facts = (v: unknown): Fact | Fact[] => { const one = (x: unknown): Fact => (typeof x === "string" ? x.slice(0, 200) : typeof x === "number" || typeof x === "boolean" ? x : null); return Array.isArray(v) ? v.slice(0, 200).map(one) : one(v); };

function parseCondition(v: unknown, depth = 0): Condition | null {
  const c = obj(v);
  if (!c || !Array.isArray(c.tests)) return null;
  const tests = c.tests.flatMap((t) => {
    const test = obj(t);
    const field = str(test?.field);
    const op = CONDITION_OPERATORS.find((o) => o === test?.op);
    return test && field && op ? [{ field, op, value: facts(test.value), ...(test.months == null ? {} : { months: Number(test.months) }) }] : [];
  });
  const groups = depth < 3 && Array.isArray(c.groups) ? c.groups.flatMap((g) => parseCondition(g, depth + 1) ?? []) : [];
  return tests.length || groups.length ? { match: c.match === "ANY" ? "ANY" : "ALL", tests, ...(groups.length ? { groups } : {}) } : null;
}

function parseSelector(v: unknown): StageSelector | null {
  const s = obj(v);
  switch (s?.kind) {
    case "RELATIONSHIP": return { kind: "RELATIONSHIP", contextCode: str(s.contextCode), level: Math.min(20, Math.max(1, Math.round(Number(s.level) || 1))) };
    case "AUTHORITY": return { kind: "AUTHORITY", contextCode: str(s.contextCode) };
    case "DEPARTMENT_HEAD": return { kind: "DEPARTMENT_HEAD" };
    case "BETWEEN": return { kind: "BETWEEN" };
    case "SENIOR": return { kind: "SENIOR" };
    case "SUBJECT": return { kind: "SUBJECT" };
    case "POSITION": return str(s.positionId) ? { kind: "POSITION", positionId: str(s.positionId)! } : null;
    case "EMPLOYEE": return str(s.employeeId) ? { kind: "EMPLOYEE", employeeId: str(s.employeeId)! } : null;
    case "USER": return str(s.userId) ? { kind: "USER", userId: str(s.userId)! } : null;
    case "GROUP": return str(s.groupId) ? { kind: "GROUP", groupId: str(s.groupId)! } : null;
    case "CAPABILITY": return str(s.capabilityCode) ? { kind: "CAPABILITY", capabilityCode: str(s.capabilityCode)! } : null;
    case "CHAIN": return Array.isArray(s.positionIds) ? { kind: "CHAIN", positionIds: s.positionIds.flatMap((p) => str(p) ?? []) } : null;
    default: return null;
  }
}

/** Kept only when set, so a workflow that does not use them reads exactly as before. */
function stageExtras(s: Record<string, unknown>): Partial<Stage> {
  const back = Array.isArray(s.sendBackTo) ? [...new Set(s.sendBackTo.flatMap((k) => str(k) ?? []))] : [];
  const tell = Array.isArray(s.alsoTell) ? s.alsoTell.slice(0, 10).flatMap((x) => parseSelector(x) ?? []).filter((x) => !["SUBJECT", "CHAIN", "AUTHORITY"].includes(x.kind)) : [];
  return {
    ...(back.length ? { sendBackTo: back } : {}), ...(tell.length ? { alsoTell: tell } : {}),
    ...(s.needsNote === true ? { needsNote: true } : {}), ...(s.needsDocument === true ? { needsDocument: true } : {}), ...(s.privateNotes === true ? { privateNotes: true } : {}), ...(s.waitForOfficer === true ? { waitForOfficer: true } : {}),
  };
}

/** Read a graph sent by a browser. Null when it is not one. */
export function parseGraph(value: unknown): WorkflowGraph | null {
  const g = obj(value);
  if (!g || !Array.isArray(g.stages) || !Array.isArray(g.transitions) || g.stages.length > 50 || g.transitions.length > 200) return null;
  const stages: Stage[] = [];
  for (const raw of g.stages) {
    const s = obj(raw);
    const key = str(s?.key);
    const action = STAGE_ACTIONS.find((a) => a === s?.action);
    if (!s || !key || !action) return null;
    const selector = parseSelector(s.selector) ?? (action === "NOTIFY" ? { kind: "DEPARTMENT_HEAD" as const } : null);
    if (!selector) return null;
    const d = obj(s.decision);
    const mode = d?.mode === "ALL" || d?.mode === "MINIMUM" ? d.mode : "ANY";
    stages.push({
      key, name: str(s.name) ?? "Stage", action, selector,
      decision: mode === "MINIMUM" ? { mode, count: Math.max(1, Math.round(Number(d?.count) || 1)) } : { mode },
      mandatory: s.mandatory !== false, independent: s.independent === true, condition: parseCondition(s.condition),
      fallback: Array.isArray(s.fallback) ? FALLBACK_STEPS.filter((f) => (s.fallback as unknown[]).includes(f)).sort((a, b) => (s.fallback as unknown[]).indexOf(a) - (s.fallback as unknown[]).indexOf(b)) : null,
      reminderAfterHours: hours(s.reminderAfterHours), escalateAfterHours: hours(s.escalateAfterHours), notifyEmployee: s.notifyEmployee === true,
      ...stageExtras(s),
    });
  }
  const transitions = g.transitions.flatMap((raw) => {
    const t = obj(raw);
    const from = str(t?.from), to = str(t?.to);
    return t && from && to ? [{ from, to, condition: parseCondition(t.condition), otherwise: t.otherwise === true }] : [];
  });
  return { version: 1, stages, transitions };
}

/** Structure, plus whether everything it names still exists here. */
export function checkGraph(graph: WorkflowGraph, org: OrgSnapshot): GraphIssue[] {
  const issues = validateGraph(graph);
  const missing = (stage: Stage, what: string) => issues.push({ level: "error", stageKey: stage.key, message: `"${stage.name}" names ${what} that no longer exists.` });
  const named = graph.stages.flatMap((stage) => [...(stage.action === "NOTIFY" ? [] : [{ stage, s: stage.selector }]), ...(stage.alsoTell ?? []).map((s) => ({ stage, s }))]);
  for (const { stage, s } of named) {
    if (s.kind === "POSITION" && !org.positions.get(s.positionId)?.isActive) missing(stage, "a position");
    if (s.kind === "EMPLOYEE" && !org.employees.has(s.employeeId)) missing(stage, "an employee");
    if (s.kind === "USER" && !org.users.get(s.userId)?.isActive) missing(stage, "a user account");
    if (s.kind === "GROUP" && !org.groups.get(s.groupId)?.isActive) missing(stage, "a group");
    if (s.kind === "CHAIN" && (!s.positionIds.length || s.positionIds.some((p) => !org.positions.get(p)?.isActive))) missing(stage, "a position");
    if ((s.kind === "RELATIONSHIP" || s.kind === "AUTHORITY") && s.contextCode && !org.contexts.has(s.contextCode)) missing(stage, "a relationship type");
  }
  const lists = new Map(fieldsFor(org).filter((f) => ["leaveType", "department", "position"].includes(f.field)).map((f) => [f.field, new Set(f.options?.map((o) => o.value))]));
  const gone = new Set(testsOf(graph).flatMap((t) => [t.value].flat().some((v) => typeof v === "string" && v !== "" && lists.has(t.field) && !lists.get(t.field)!.has(v)) ? [t.field] : []));
  for (const field of gone) issues.push({ level: "error", stageKey: null, message: `A condition names a ${{ leaveType: "leave type", department: "department", position: "position" }[field]} that no longer exists.` });
  return issues;
}

async function nextVersion(tx: Tx, organizationId: string, templateId: string): Promise<number> {
  const last = await tx.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: templateKey(templateId) }, orderBy: { version: "desc" }, select: { version: true } });
  return (last?.version ?? 0) + 1;
}

/** One key for every workflow made here. How the library files a workflow never decides how its requests are handled. */
const ENGINE_KEY = "leave";
const ARCHIVED = "This workflow is archived. Bring it back first.";

export async function createTemplate(actor: Actor, input: { name: string; description?: string | null; family: string; graph: WorkflowGraph; /** The workflow it was copied from. */ copyOf?: string }): Promise<Result<{ templateId: string; versionId: string }>> {
  const name = input.name.trim().slice(0, 120);
  if (!name) return refuse("Give the workflow a name.");
  return changing(actor.organizationId, async (tx) => {
    if (await tx.workflowTemplate.findFirst({ where: { organizationId: actor.organizationId, name: { equals: name, mode: "insensitive" } } })) return refuse("Another workflow already has this name.");
    const template = await tx.workflowTemplate.create({ data: { organizationId: actor.organizationId, name, description: input.description?.trim() || null, family: input.family, createdByUserId: actor.userId } });
    const version = await tx.approvalPolicyVersion.create({ data: { organizationId: actor.organizationId, processKey: templateKey(template.id), version: 1, config: input.graph as unknown as Prisma.InputJsonValue, createdByUserId: actor.userId } });
    await audit(tx, actor, { action: "CREATE", entityType: "WorkflowTemplate", entityId: template.id, description: input.copyOf ? `Created the workflow "${name}" as a copy of "${input.copyOf}".` : `Created the workflow "${name}".`, after: { name, family: input.family } });
    return { ok: true, message: "Workflow created as a draft.", templateId: template.id, versionId: version.id };
  });
}

/** A new draft with the same stages. The rules of who uses it are not copied. */
export async function duplicateTemplate(actor: Actor, templateId: string): Promise<Result<{ templateId: string; versionId: string }>> {
  const { organizationId } = actor;
  const [template, versions, names] = await Promise.all([
    prisma.workflowTemplate.findFirst({ where: { id: templateId, organizationId, isActive: true } }),
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: templateKey(templateId) }, orderBy: { version: "desc" }, select: { status: true, config: true } }),
    prisma.workflowTemplate.findMany({ where: { organizationId }, select: { name: true } }),
  ]);
  const shown = shownVersion(versions);
  if (!template || !shown) return refuse("We couldn't find this workflow. It may have been deleted — refresh the page.");
  return createTemplate(actor, { name: copyName(template.name, names.map((t) => t.name)), description: template.description, family: template.family, graph: shown.config as unknown as WorkflowGraph, copyOf: template.name });
}

/** Save the one draft of a template, starting one when there is none. */
export async function saveDraft(actor: Actor, input: { templateId: string; graph: WorkflowGraph; changeNote?: string | null; expectedUpdatedAt?: string | null }): Promise<Result<{ versionId: string; updatedAt: string }>> {
  return changing(actor.organizationId, async (tx) => {
    const template = await tx.workflowTemplate.findFirst({ where: { id: input.templateId, organizationId: actor.organizationId, isActive: true } });
    if (!template) return refuse("We couldn't find this workflow. It may have been deleted — refresh the page.");
    if (template.archivedAt) return refuse(ARCHIVED);
    if (await tx.approvalPolicyVersion.findFirst({ where: { organizationId: actor.organizationId, processKey: templateKey(template.id), status: "SUBMITTED" }, select: { id: true } })) return refuse("This workflow is waiting to be checked. Take it back first, then change it.");
    const draft = await tx.approvalPolicyVersion.findFirst({ where: { organizationId: actor.organizationId, processKey: templateKey(template.id), status: "DRAFT" } });
    if (draft && input.expectedUpdatedAt && draft.updatedAt.toISOString() !== input.expectedUpdatedAt) return refuse("Someone else saved this draft. Refresh to see their changes.");
    const data = { config: input.graph as unknown as Prisma.InputJsonValue, changeNote: input.changeNote?.trim().slice(0, 500) || null, editedByUserId: actor.userId };
    const row = draft
      ? await tx.approvalPolicyVersion.update({ where: { id: draft.id }, data })
      : await tx.approvalPolicyVersion.create({ data: { ...data, organizationId: actor.organizationId, processKey: templateKey(template.id), version: await nextVersion(tx, actor.organizationId, template.id), createdByUserId: actor.userId } });
    await audit(tx, actor, { action: "UPDATE", entityType: "WorkflowTemplate", entityId: template.id, description: `Saved a draft of "${template.name}" (version ${row.version}).`, before: draft?.config, after: row.config });
    return { ok: true, message: "Draft saved.", versionId: row.id, updatedAt: row.updatedAt.toISOString() };
  });
}

export async function activate(tx: Tx, row: ApprovalPolicyVersion, userId: string | null, now: Date): Promise<{ templateId: string; name: string; definitionId: string }> {
  const templateId = row.processKey.slice("template:".length);
  const template = await tx.workflowTemplate.findUniqueOrThrow({ where: { id: templateId } });
  const graph = row.config as unknown as WorkflowGraph;
  const all = { stages: Object.fromEntries(graph.stages.map((s) => [s.key, "DONE" as const])), edges: {}, ended: true };
  const definition = await tx.workflowDefinition.create({
    data: {
      organizationId: row.organizationId, workflowKey: ENGINE_KEY, name: template.name, sourceType: "TEMPLATE", sourceKey: template.id, category: `v${row.version}`,
      kind: finalOutcome(graph, all) === "APPROVED" ? "APPROVE" : "ACKNOWLEDGE",
      contentHash: createHash("sha256").update(JSON.stringify(graph)).digest("hex").slice(0, 32),
      graph: graph as unknown as Prisma.InputJsonValue, templateVersion: row.version, createdByUserId: userId,
    },
  });
  await tx.approvalPolicyVersion.updateMany({ where: { organizationId: row.organizationId, processKey: row.processKey, status: "ACTIVE" }, data: { status: "SUPERSEDED" } });
  await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "ACTIVE", activatedAt: now, activatedByUserId: userId, effectiveFrom: row.effectiveFrom ?? now } });
  await tx.workflowTemplate.update({ where: { id: template.id }, data: { definitionId: definition.id } });
  return { templateId, name: template.name, definitionId: definition.id };
}

/** Publish the draft now, or on a later date. New requests only. */
export async function publishDraft(actor: Actor, input: { templateId: string; org: OrgSnapshot; effectiveFrom?: Date | null; now?: Date; /** The draft its effects were shown for. */ expectedUpdatedAt?: string | null; /** Those effects, kept with the version. */ impact?: unknown; /** Copying routes already in use when the organisation switches over. */ carryOver?: boolean }): Promise<Result> {
  const now = input.now ?? new Date();
  return changing(actor.organizationId, async (tx) => {
    if (!input.carryOver && (await getGovernancePolicy(actor.organizationId, tx)).approveWorkflowChanges) return refuse("Someone else has to check a workflow before it is published. Send it to be checked.");
    const row = await tx.approvalPolicyVersion.findFirst({ where: { organizationId: actor.organizationId, processKey: templateKey(input.templateId), status: "DRAFT" } });
    if (!row) return refuse("There is no draft to publish.");
    if (await tx.workflowTemplate.findFirst({ where: { id: input.templateId, archivedAt: { not: null } }, select: { id: true } })) return refuse(ARCHIVED);
    if (input.expectedUpdatedAt && row.updatedAt.toISOString() !== input.expectedUpdatedAt) return refuse("This draft was changed since you looked at it. Refresh, and check what it changes again.");
    const kept = input.impact == null ? {} : { impact: asJson(input.impact) };
    const error = checkGraph(row.config as unknown as WorkflowGraph, input.org).find((i) => i.level === "error");
    if (error) return refuse(`Not published. ${error.message}`);
    if (input.effectiveFrom && input.effectiveFrom > now) {
      if (await tx.approvalPolicyVersion.findFirst({ where: { organizationId: actor.organizationId, processKey: row.processKey, status: "SCHEDULED" } })) return refuse("Another version is already scheduled. Cancel it first.");
      await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "SCHEDULED", effectiveFrom: input.effectiveFrom, ...kept } });
      await audit(tx, actor, { action: "SCHEDULE", entityType: "WorkflowTemplate", entityId: input.templateId, description: `Scheduled version ${row.version} of a workflow.`, after: { effectiveFrom: input.effectiveFrom } });
      return { ok: true, message: "Scheduled. It takes over on that date." };
    }
    if (input.impact != null) await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: kept });
    const done = await activate(tx, row, actor.userId, now);
    await audit(tx, actor, { action: "PUBLISH", entityType: "WorkflowTemplate", entityId: done.templateId, description: `Published version ${row.version} of "${done.name}".`, after: { version: row.version, definitionId: done.definitionId } });
    return { ok: true, message: `Version ${row.version} is live for new requests. Requests already open keep their own version.` };
  });
}

/** Drop a draft, or stop a scheduled version. Kept in history. */
export async function discardVersion(actor: Actor, versionId: string): Promise<Result> {
  return changing(actor.organizationId, async (tx) => {
    const row = await tx.approvalPolicyVersion.findFirst({ where: { id: versionId, organizationId: actor.organizationId, processKey: { startsWith: "template:" }, status: { in: ["DRAFT", "SCHEDULED"] } } });
    if (!row) return refuse("That version can no longer be discarded.");
    await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "DISCARDED" } });
    await audit(tx, actor, { action: "DISCARD", entityType: "WorkflowTemplate", entityId: row.processKey.slice(9), description: `Discarded version ${row.version} of a workflow.` });
    return { ok: true, message: "Discarded." };
  });
}

/** Change what a workflow is called. Its stages and versions are not touched. */
export async function renameTemplate(actor: Actor, input: { templateId: string; name: string; description: string | null; /** Where the library files it. Left out = as it is. */ family?: string }): Promise<Result> {
  const name = input.name.trim().slice(0, 120), description = input.description?.trim() || null;
  if (!name) return refuse("Give the workflow a name.");
  return changing(actor.organizationId, async (tx) => {
    const template = await tx.workflowTemplate.findFirst({ where: { id: input.templateId, organizationId: actor.organizationId, isActive: true } });
    if (!template) return refuse("We couldn't find this workflow. It may have been deleted — refresh the page.");
    if (await tx.workflowTemplate.findFirst({ where: { organizationId: actor.organizationId, id: { not: template.id }, name: { equals: name, mode: "insensitive" } } })) return refuse("Another workflow already has this name.");
    const family = input.family ?? template.family;
    await tx.workflowTemplate.update({ where: { id: template.id }, data: { name, description, family } });
    await audit(tx, actor, { action: "UPDATE", entityType: "WorkflowTemplate", entityId: template.id, description: `Changed the details of the workflow "${template.name}".`, before: { name: template.name, description: template.description, family: template.family }, after: { name, description, family } });
    return { ok: true, message: "Saved." };
  });
}

/** Who would have no workflow for leave or appraisals if this one's rules ended. Null = nobody. */
async function leftWithout(tx: Tx, organizationId: string, templateId: string, rules: { effectiveFrom: Date }[], now: Date): Promise<string | null> {
  if (!rules.length) return null;
  const setting = await tx.domainSetting.findUnique({ where: { organizationId_settingCode: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE } }, select: { value: true } });
  const live = parseWorkflowEngineSettings(setting?.value ?? {});
  if (live.leaveMode !== "GOVERNANCE" && live.appraisalMode !== "GOVERNANCE") return null;
  const org = await loadOrgSnapshot(organizationId, { db: tx });
  const published = await loadPublished(organizationId, tx);
  const without: OrgSnapshot = { ...org, rules: org.rules.filter((r) => r.templateId !== templateId) };
  const today = dayFrom(dayNumber(now));
  const days = [today, ...rules.map((r) => r.effectiveFrom).filter((d) => d > today)];
  const left = new Set<string>(), kinds = new Set<string>();
  const types = [...(live.leaveMode === "GOVERNANCE" ? leaveKinds(org) : []), ...(live.appraisalMode === "GOVERNANCE" ? appraisalKinds(org) : [])];
  for (const e of org.employees.values()) {
    if (e.isBoard || !["ACTIVE", "ON_LEAVE"].includes(e.status)) continue;
    for (const type of types) for (const at of days) {
      const has = chooseWorkflow(org, published, e.id, type, at);
      if (has.status !== "FOUND" || has.templateId !== templateId || chooseWorkflow(without, published, e.id, type, at).status === "FOUND") continue;
      left.add(e.name);
      kinds.add(org.contexts.get(type)?.name ?? type);
    }
  }
  return left.size ? `${left.size === 1 ? `${[...left][0]} would` : `${left.size} people would`} have no workflow for ${[...kinds].join(", ").toLowerCase()}. Give another workflow to them first: open it and use its Rules tab.` : null;
}

/** Put a workflow away: its rules end and nobody uses it. Its versions, and any draft, stay as they are. */
export async function archiveTemplate(actor: Actor, input: { templateId: string; mayPublish: boolean; now?: Date }): Promise<Result> {
  const now = input.now ?? new Date(), { organizationId } = actor;
  return changing(organizationId, async (tx) => {
    const template = await tx.workflowTemplate.findFirst({ where: { id: input.templateId, organizationId, isActive: true } });
    if (!template) return refuse("We couldn't find this workflow. It may have been deleted — refresh the page.");
    if (template.archivedAt) return refuse("This workflow is already archived.");
    const rules = await tx.governanceRule.findMany({ where: { organizationId, templateId: template.id, endedAt: null } });
    if (!input.mayPublish && (template.definitionId || rules.length)) return refuse("Only someone who may publish workflows can archive one that has been published or given to a request.");
    const waiting = await tx.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: templateKey(template.id), status: { in: ["SUBMITTED", "SCHEDULED"] } }, select: { status: true } });
    if (waiting) return refuse(waiting.status === "SUBMITTED" ? "A version is waiting to be checked. Take it back first." : "A version is scheduled. Cancel it under History first.");
    const without = await leftWithout(tx, organizationId, template.id, rules, now);
    if (without) return refuse(`Not archived. ${without}`);
    if (rules.length) await tx.governanceRule.updateMany({ where: { id: { in: rules.map((r) => r.id) } }, data: { endedAt: now, endedByUserId: actor.userId } });
    await tx.workflowTemplate.update({ where: { id: template.id }, data: { archivedAt: now, archivedByUserId: actor.userId } });
    await audit(tx, actor, { action: "ARCHIVE", entityType: "WorkflowTemplate", entityId: template.id, description: `Archived the workflow "${template.name}".`, before: { rules } });
    return { ok: true, message: `"${template.name}" was archived.` };
  });
}

/** Bring one back. Its earlier rules stay ended, so nobody is moved to it by surprise. */
export async function restoreTemplate(actor: Actor, templateId: string): Promise<Result> {
  return changing(actor.organizationId, async (tx) => {
    const template = await tx.workflowTemplate.findFirst({ where: { id: templateId, organizationId: actor.organizationId, isActive: true } });
    if (!template) return refuse("We couldn't find this workflow. It may have been deleted — refresh the page.");
    if (!template.archivedAt) return refuse("This workflow is not archived.");
    await tx.workflowTemplate.update({ where: { id: template.id }, data: { archivedAt: null, archivedByUserId: null } });
    await audit(tx, actor, { action: "RESTORE", entityType: "WorkflowTemplate", entityId: template.id, description: `Brought back the workflow "${template.name}".`, before: { archivedAt: template.archivedAt, archivedByUserId: template.archivedByUserId } });
    return { ok: true, message: `"${template.name}" is back. Nobody uses it until it is given to a kind of request under Rules.` };
  });
}

/**
 * Take a workflow out of use for good and end its rules. The row stays, hidden,
 * because past requests and ended rules point at it; its name is free again.
 */
export async function deleteTemplate(actor: Actor, input: { templateId: string; mayPublish: boolean; now?: Date }): Promise<Result> {
  const now = input.now ?? new Date();
  return changing(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const template = await tx.workflowTemplate.findFirst({ where: { id: input.templateId, organizationId, isActive: true } });
    if (!template) return refuse("That workflow has already been deleted.");
    const rules = await tx.governanceRule.findMany({ where: { organizationId, templateId: template.id, endedAt: null } });
    const waiting = { organizationId, processKey: templateKey(template.id), status: { in: ["DRAFT" as const, "SUBMITTED" as const, "SCHEDULED" as const] } };
    const scheduled = await tx.approvalPolicyVersion.count({ where: { ...waiting, status: "SCHEDULED" } });
    if (!input.mayPublish && (template.definitionId || rules.length || scheduled)) return refuse("Only someone who may publish workflows can delete one that has been published or given to a request.");

    const without = await leftWithout(tx, organizationId, template.id, rules, now);
    if (without) return refuse(`Not deleted. ${without}`);

    if (rules.length) await tx.governanceRule.updateMany({ where: { id: { in: rules.map((r) => r.id) } }, data: { endedAt: now, endedByUserId: actor.userId } });
    await tx.approvalPolicyVersion.updateMany({ where: waiting, data: { status: "DISCARDED" } });
    await tx.workflowTemplate.update({ where: { id: template.id }, data: { isActive: false, name: `${template.name} (deleted ${template.id})` } });
    await audit(tx, actor, { action: "DELETE", entityType: "WorkflowTemplate", entityId: template.id, description: `Deleted the workflow "${template.name}".`, before: { name: template.name, description: template.description, rules } });
    return { ok: true, message: `"${template.name}" was deleted.` };
  });
}

/** Scheduler: versions whose date has come. */
export async function activateScheduledTemplates(now = new Date()): Promise<{ activated: number }> {
  const due = await prisma.approvalPolicyVersion.findMany({ where: { status: "SCHEDULED", processKey: { startsWith: "template:" }, effectiveFrom: { lte: now } }, orderBy: { effectiveFrom: "asc" } });
  let activated = 0;
  for (const row of due) {
    activated += await changing(row.organizationId, async (tx) => {
      const fresh = await tx.approvalPolicyVersion.findFirst({ where: { id: row.id, status: "SCHEDULED" } });
      if (!fresh) return 0;
      await activate(tx, fresh, fresh.reviewedByUserId ?? fresh.createdByUserId, now);
      return 1;
    });
  }
  return { activated };
}

export type ChosenWorkflow = { status: "FOUND"; definitionId: string; templateId: string; name: string; version: number | null; graph: WorkflowGraph; ruleId: string } | { status: "NONE" | "CONFLICT"; message: string };
export type PublishedTemplates = Map<string, { definitionId: string; name: string; version: number | null; graph: WorkflowGraph }>;

export async function loadPublished(organizationId: string, db: Tx | typeof prisma = prisma): Promise<PublishedTemplates> {
  const templates = await db.workflowTemplate.findMany({ where: { organizationId, isActive: true, definitionId: { not: null } } });
  const definitions = await db.workflowDefinition.findMany({ where: { id: { in: templates.map((t) => t.definitionId!) } }, select: { id: true, graph: true, templateVersion: true } });
  const byId = new Map(definitions.map((d) => [d.id, d]));
  return new Map(templates.flatMap((t) => {
    const d = byId.get(t.definitionId!);
    return d?.graph ? [[t.id, { definitionId: d.id, name: t.name, version: d.templateVersion, graph: d.graph as unknown as WorkflowGraph }] as const] : [];
  }));
}

/** The workflow for one person and request type, by the same precedence as officers. */
export function chooseWorkflow(org: OrgSnapshot, published: PublishedTemplates, employeeId: string, requestType: string, at: Date): ChosenWorkflow {
  const found = resolveRule(org, { kind: "WORKFLOW", contextCode: requestType, scope: subjectScope(org, employeeId), at });
  if (found.status === "NONE") return { status: "NONE", message: "No workflow has been set for this request." };
  if (found.status === "CONFLICT") return { status: "CONFLICT", message: "Two workflow rules of the same strength apply. One has to be ended." };
  const { rule } = found.match;
  const template = published.get(rule.templateId ?? "");
  if (!template) return { status: "NONE", message: "The workflow chosen for this request has not been published." };
  return { status: "FOUND", templateId: rule.templateId!, ruleId: rule.id, ...template };
}

