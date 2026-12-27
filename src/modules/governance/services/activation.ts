/**
 * Moving leave from the earlier engine to this one, and back.
 *
 * prepare: writes today's leave routes as published workflows (inserts only).
 * compare: works out both routes for everyone, without writing.
 * switchEngine: changes which engine NEW requests start on. A request stays on
 * the engine it started on until it ends.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { CAPACITY_LABEL } from "@/src/modules/governance/lib/authority";
import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import { judge, POOL, stagesFromSteps, withTopOfLine, type Verdict, type Who } from "@/src/modules/governance/lib/activation";
import { dayFrom, dayNumber, type OrgSnapshot, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { simulate, type Simulation } from "@/src/modules/governance/lib/plan";
import { setRules, type RuleInput } from "@/src/modules/governance/services/authority-setup";
import { audit, changing, refuse, type Actor, type Result, type Tx } from "@/src/modules/governance/services/shared";
import { loadForRoutes } from "@/src/modules/governance/services/impact";
import { chooseWorkflow, createTemplate, loadPublished, publishDraft } from "@/src/modules/governance/services/templates";
import { LEAVE_CATEGORY_PIPELINE_KEYS, type LeaveCategoryPipelineKey } from "@/src/modules/hr/lib/leave-category-pipeline";
import { parseWorkflowEngineSettings, WORKFLOW_ENGINE_SETTING_CODE, type WorkflowEngineSettings } from "@/src/modules/workflow/lib/workflow-engine-settings";
import { resolveLeaveEngineRoute } from "@/src/modules/workflow/services/leave-workflow-engine";

const LABEL: Record<LeaveCategoryPipelineKey, string> = { SICK: "Sick leave", VACATION: "Vacation leave", PERSONAL: "Personal leave", OTHER: "Other leave" };
const staff = (org: OrgSnapshot) => [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status)).sort((a, b) => a.name.localeCompare(b.name));
const run = (org: OrgSnapshot, graph: WorkflowGraph, employeeId: string, category: string, at: Date): Simulation =>
  simulate(org, graph, { requestType: leaveRequestType(category), subjectEmployeeId: employeeId, initiatorUserId: org.employees.get(employeeId)?.userId ?? null, days: 5, amount: null, facts: { days: 5, leaveCategory: category }, asOf: at });

const hasLeaveRules = (org: OrgSnapshot) => org.rules.some((r) => r.kind === "WORKFLOW" && (r.contextCode === "leave" || LEAVE_CATEGORY_PIPELINE_KEYS.some((c) => r.contextCode === leaveRequestType(c))));

export async function prepareFromToday(actor: Actor): Promise<Result<{ workflows: number; rules: number }>> {
  const { organizationId } = actor;
  const org = await loadOrgSnapshot(organizationId);
  if (hasLeaveRules(org)) return refuse("Leave already has workflows. Change them in Workflow Studio.");
  const at = dayFrom(dayNumber(new Date()));
  // Today's absences must not shape a permanent route.
  const everyoneIn: OrgSnapshot = { ...org, absences: [] };
  const rules: RuleInput[] = [];
  const templates = new Map<string, { name: string; graph: WorkflowGraph }>();
  const wanted: { category: LeaveCategoryPipelineKey; scopeType: "ORGANIZATION" | "POSITION" | "EMPLOYEE"; scopeId: string | null; key: string }[] = [];

  for (const category of LEAVE_CATEGORY_PIPELINE_KEYS) {
    const people = await Promise.all(staff(org).map(async (e) => {
      const today = await resolveLeaveEngineRoute({ organizationId, employeeId: e.id, category });
      const plain = stagesFromSteps(today.spec.steps);
      const held = new Set(run(everyoneIn, linearGraph(plain), e.id, category, at).stages.flatMap((p) => (p.kind === "HOLD" ? [p.stage.key] : [])));
      const stages = withTopOfLine(plain, held, today.route);
      const changed = stages.some((s, i) => s !== plain[i]);
      return { e, key: JSON.stringify(stages), stages, label: `${today.policy.profileName ? `, ${today.policy.profileName}` : ""}${changed ? ", nobody above" : ""}`, usual: today.policy.source === "org_category" && !changed };
    }));
    if (people.length === 0) continue;
    // The organisation's own route, or the commonest when nobody follows it.
    const count = new Map<string, number>();
    for (const p of people) count.set(p.key, (count.get(p.key) ?? 0) + (p.usual ? 1000 : 1));
    const usual = [...count].sort((a, b) => b[1] - a[1])[0]![0];
    for (const p of people) {
      const id = `${category}|${p.key}`;
      if (templates.has(id)) continue;
      const base = `${LABEL[category]}${p.key === usual ? "" : p.label}`;
      const taken = [...templates.values()].filter((t) => t.name === base || t.name.startsWith(`${base} (`)).length;
      templates.set(id, { name: taken ? `${base} (${taken + 1})` : base, graph: linearGraph(p.stages) });
    }
    wanted.push({ category, scopeType: "ORGANIZATION", scopeId: null, key: `${category}|${usual}` });
    const done = new Set<string>();
    for (const p of people) {
      if (p.key === usual || done.has(p.e.id)) continue;
      const together = p.e.positionId ? people.filter((x) => x.e.positionId === p.e.positionId) : [];
      const sameSeat = together.length > 0 && together.every((x) => x.key === p.key);
      for (const x of sameSeat ? together : [p]) done.add(x.e.id);
      wanted.push({ category, scopeType: sameSeat ? "POSITION" : "EMPLOYEE", scopeId: sameSeat ? p.e.positionId : p.e.id, key: `${category}|${p.key}` });
    }
  }
  if (templates.size === 0) return refuse("There are no active employees to prepare routes for.");

  const ids = new Map<string, string>();
  for (const [key, t] of templates) {
    // A run that stopped half way left these behind; use them again only if unchanged.
    const existing = await prisma.workflowTemplate.findFirst({ where: { organizationId, name: t.name }, select: { id: true } });
    if (existing) {
      const published = (await loadPublished(organizationId)).get(existing.id);
      if (JSON.stringify(published?.graph) !== JSON.stringify(JSON.parse(JSON.stringify(t.graph)))) return refuse(`A workflow called "${t.name}" already exists and is different. Rename it first.`);
      ids.set(key, existing.id);
      continue;
    }
    const made = await createTemplate(actor, { name: t.name, description: "Made from the leave route in use before the switch.", family: "leave", graph: t.graph });
    if (!made.ok) return made;
    const live = await publishDraft(actor, { templateId: made.templateId, org, carryOver: true });
    if (!live.ok) return refuse(`"${t.name}": ${live.message}`);
    ids.set(key, made.templateId);
  }
  for (const w of wanted) rules.push({ kind: "WORKFLOW", contextCode: leaveRequestType(w.category), scopeType: w.scopeType, scopeId: w.scopeId, templateId: ids.get(w.key)!, effectiveFrom: at, reason: "Made from the leave route in use before the switch." });
  const set = await setRules(actor, rules);
  if (!set.ok) return set;
  return { ok: true, message: `Made ${templates.size} workflows and ${rules.length} rules from today's routes. Nothing is switched yet.`, workflows: templates.size, rules: rules.length };
}

// ---------------------------------------------------------------- comparison

export type ComparedRoute = { employeeId: string; employee: string; number: string; request: string; today: string; next: string; verdict: Verdict };
export type Comparison = { routes: number; counts: Record<Verdict, number>; rows: ComparedRoute[] };

export async function compareWithToday(organizationId: string): Promise<Comparison> {
  const { org, published } = await loadForRoutes(organizationId);
  const at = dayFrom(dayNumber(new Date()));
  const rows: ComparedRoute[] = [];
  for (const category of LEAVE_CATEGORY_PIPELINE_KEYS) {
    rows.push(...(await Promise.all(staff(org).map(async (e): Promise<ComparedRoute> => {
      const old = (await resolveLeaveEngineRoute({ organizationId, employeeId: e.id, category })).route;
      const name = (id: string | null | undefined) => org.users.get(id ?? "")?.name ?? "Unknown user";
      const pool = (code: string | null | undefined) => ({ id: POOL, text: `anyone with ${code ?? "leave.manage"}` });
      const today = old.ok ? old.steps.map((s): Who => (s.assignee ? { id: s.assignee.userId, text: name(s.assignee.userId) } : pool(s.capabilityCode))) : null;
      const chosen = chooseWorkflow(org, published, e.id, leaveRequestType(category), at);
      const s = chosen.status === "FOUND" ? run(org, chosen.graph, e.id, category, at) : null;
      const officers = s?.stages.flatMap((p) => (p.kind === "ASSIGN" ? p.officers.slice(0, Math.max(p.required, 1)) : [])) ?? [];
      const next = s && !s.held ? officers.map((o): Who => (o.userId ? { id: o.userId, text: o.capacity === "PRIMARY" ? o.name : `${o.name} (${CAPACITY_LABEL[o.capacity]})` } : pool(o.capabilityCode))) : null;
      const held = s?.stages.find((p) => p.kind === "HOLD");
      const verdict = judge(today, next, {
        cover: officers.some((o) => o.onBehalfOf != null) || (old.ok && old.steps.some((x) => x.delegationKind != null || x.originalAssigneeUserId != null)),
        consolidated: s?.stages.some((p) => p.kind === "CONSOLIDATE") ?? false,
      });
      const join = (list: Who[]) => list.map((w) => w.text).join(", then ") || "nobody signs";
      return { employeeId: e.id, employee: e.name, number: e.number, request: LABEL[category], today: today ? join(today) : `No route: ${old.ok ? "" : old.message}`, next: next ? join(next) : chosen.status !== "FOUND" ? chosen.message : `On hold at ${held?.stage.name ?? "a stage"}`, verdict };
    }))));
  }
  const counts: Comparison["counts"] = { SAME: 0, COVER: 0, ONE_SIGNATURE: 0, DIFFERENT: 0, BLOCKED: 0, NO_ROUTE_EITHER: 0 };
  for (const r of rows) counts[r.verdict] += 1;
  return { routes: rows.length, counts, rows: rows.filter((r) => r.verdict !== "SAME") };
}

// ---------------------------------------------------------------- the switch

export async function openRequests(organizationId: string): Promise<{ earlier: number; governed: number }> {
  const open = { organizationId, workflowKey: "leave", mode: "AUTHORITATIVE" as const };
  const [earlier, governed] = await Promise.all([
    prisma.leaveRequest.count({ where: { organizationId, status: { in: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] } } }),
    prisma.workflowInstance.count({ where: { ...open, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] } } }),
  ]);
  return { earlier: Math.max(0, earlier - governed), governed };
}

export async function readEngineSetting(tx: Tx, organizationId: string) {
  const row = await tx.domainSetting.findUnique({ where: { organizationId_settingCode: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE } } });
  return parseWorkflowEngineSettings(row?.value ?? {});
}
export async function saveEngineSetting(tx: Tx, organizationId: string, settings: WorkflowEngineSettings) {
  const value = settings as unknown as Prisma.InputJsonValue;
  await tx.domainSetting.upsert({ where: { organizationId_settingCode: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE } }, update: { value, version: { increment: 1 } }, create: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE, moduleKey: "hr", name: "Workflow engine", dataType: "JSON", value } });
}

export async function switchEngine(actor: Actor, input: { to: "GOVERNANCE" | "AUTHORITATIVE"; acceptDifferences: boolean; reason: string }): Promise<Result> {
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 5) return refuse("Give a short reason. It goes on the record.");
  let comparison: Comparison | null = null;
  if (input.to === "GOVERNANCE") {
    comparison = await compareWithToday(actor.organizationId);
    const { BLOCKED, DIFFERENT } = comparison.counts;
    if (comparison.routes === 0) return refuse("There are no employees to route.");
    if (BLOCKED) return refuse(`Not switched. ${BLOCKED} ${BLOCKED === 1 ? "route has" : "routes have"} nobody who can sign. Fix these first.`);
    if (DIFFERENT && !input.acceptDifferences) return refuse(`Not switched. ${DIFFERENT} ${DIFFERENT === 1 ? "route goes" : "routes go"} to different officers. Read the list, then confirm it is what you want.`);
  }
  return changing(actor.organizationId, async (tx) => {
    const before = await readEngineSetting(tx, actor.organizationId);
    if (before.leaveMode === input.to) return refuse("It is already set that way.");
    if (input.to === "AUTHORITATIVE" && before.leaveMode !== "GOVERNANCE") return refuse("The earlier process is already in use.");
    const after = { ...before, leaveMode: input.to };
    await saveEngineSetting(tx, actor.organizationId, after);
    await audit(tx, actor, { action: "UPDATE", entityType: "DomainSetting", entityId: WORKFLOW_ENGINE_SETTING_CODE, description: `New leave requests switched from ${before.leaveMode} to ${input.to}. Reason: ${reason}`, before, after: { ...before, leaveMode: input.to, comparison: comparison?.counts ?? null } });
    return { ok: true, message: input.to === "GOVERNANCE" ? "Switched. New leave requests use these workflows. Requests already open finish as they started." : "Switched back. New leave requests use the earlier process. Requests already open here finish here." };
  });
}
