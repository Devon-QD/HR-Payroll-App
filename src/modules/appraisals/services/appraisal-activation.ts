/** Moving appraisals onto Workflow Studio, and back. The same three steps as leave: prepare, compare, switch. */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { RouteStep } from "@/src/modules/approvals/lib/editable-policies";
import { appraisalWorkflowProblem } from "@/src/modules/appraisals/lib/appraisal-governed";
import { readAppraisalConfig, resolveApprovalRoute, resolveAppraisalSupervisor, type ApprovalRouteStep } from "@/src/modules/appraisals/services/appraisal-routing";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { judge, POOL, type Verdict, type Who } from "@/src/modules/governance/lib/activation";
import { CAPACITY_LABEL } from "@/src/modules/governance/lib/authority";
import { APPRAISAL_KIND_CODES } from "@/src/modules/governance/lib/contexts";
import { appraisalGraph } from "@/src/modules/governance/lib/graph-edit";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { dayFrom, dayNumber, type OrgSnapshot, type StageSelector } from "@/src/modules/governance/lib/model";
import { simulate } from "@/src/modules/governance/lib/plan";
import { readEngineSetting, saveEngineSetting, type ComparedRoute, type Comparison } from "@/src/modules/governance/services/activation";
import { setRules } from "@/src/modules/governance/services/authority-setup";
import { loadForRoutes } from "@/src/modules/governance/services/impact";
import { audit, changing, refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { chooseWorkflow, createTemplate, loadPublished, publishDraft } from "@/src/modules/governance/services/templates";
import { WORKFLOW_ENGINE_SETTING_CODE } from "@/src/modules/workflow/lib/workflow-engine-settings";

const NAME = "Performance appraisal";
const staff = (org: OrgSnapshot) => [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status)).sort((a, b) => a.name.localeCompare(b.name));

function selectorOf(step: RouteStep): StageSelector {
  if (step.assigneeKind === "POSITION") return { kind: "POSITION", positionId: step.positionId ?? "" };
  if (step.assigneeKind === "CAPABILITY") return { kind: "CAPABILITY", capabilityCode: step.capabilityCode ?? "people.manage" };
  return { kind: "RELATIONSHIP", contextCode: null, level: step.assigneeKind === "IMMEDIATE_SUPERVISOR" ? 1 : 2 };
}

export async function prepareAppraisals(actor: Actor): Promise<Result> {
  const { organizationId } = actor;
  const org = await loadOrgSnapshot(organizationId);
  if (org.rules.some((r) => r.kind === "WORKFLOW" && !r.endedAt && (APPRAISAL_KIND_CODES as readonly string[]).includes(r.contextCode))) return refuse("Appraisals already have a workflow. Change it in Workflow Studio.");
  const config = await readAppraisalConfig(organizationId);
  const graph = appraisalGraph({ hr: selectorOf(config.hrReviewer), hrName: config.hrReviewer.label || undefined, final: selectorOf(config.finalApprover), finalName: config.finalApprover.label || undefined });
  const about = "Made from the appraisal route in use before the switch.";
  // A run that stopped half way left this behind; use it again only if unchanged.
  const existing = await prisma.workflowTemplate.findFirst({ where: { organizationId, name: NAME }, select: { id: true } });
  let templateId = existing?.id;
  if (existing) {
    const published = (await loadPublished(organizationId)).get(existing.id);
    if (JSON.stringify(published?.graph) !== JSON.stringify(JSON.parse(JSON.stringify(graph)))) return refuse(`A workflow called "${NAME}" already exists and is different. Rename it first.`);
  } else {
    const made = await createTemplate(actor, { name: NAME, description: about, family: "appraisal", graph });
    if (!made.ok) return made;
    const live = await publishDraft(actor, { templateId: made.templateId, org, carryOver: true });
    if (!live.ok) return refuse(`"${NAME}": ${live.message}`);
    templateId = made.templateId;
  }
  const set = await setRules(actor, [{ kind: "WORKFLOW", contextCode: "appraisal", scopeType: "ORGANIZATION", scopeId: null, templateId: templateId!, effectiveFrom: dayFrom(dayNumber(new Date())), reason: about }]);
  if (!set.ok) return set;
  return { ok: true, message: "Made one workflow from today's appraisal route. Nothing is switched yet." };
}

/** The same officer several times running is one part of the route. */
const inTurn = (list: Who[]) => list.filter((w, i) => w.id === POOL || w.id !== list[i - 1]?.id);

export async function compareAppraisals(organizationId: string): Promise<Comparison> {
  const { org, published } = await loadForRoutes(organizationId);
  const at = dayFrom(dayNumber(new Date()));
  const config = await readAppraisalConfig(organizationId);
  const codes = [config.hrReviewer, config.finalApprover].map((s) => s.capabilityCode ?? "people.manage");
  const holders = (await prisma.userRole.findMany({ where: { ...effectiveUserRoleWhere(), user: { organizationId, isActive: true }, role: { isActive: true, permissions: { some: { permission: { code: { in: codes }, isActive: true } } } } }, select: { userId: true, role: { select: { permissions: { where: { permission: { code: { in: codes } } }, select: { permission: { select: { code: true } } } } } } } })).flatMap((r) => r.role.permissions.map((p) => ({ userId: r.userId, code: p.permission.code })));
  const rows = await Promise.all(staff(org).map(async (e): Promise<ComparedRoute> => {
    const [supervisor, route] = await Promise.all([resolveAppraisalSupervisor(organizationId, e.id), resolveApprovalRoute(organizationId, e.id)]);
    const name = (id: string) => org.users.get(id)?.name ?? "Unknown user";
    const who = (s: ApprovalRouteStep): Who => (s.userId ? { id: s.userId, text: name(s.userId) } : { id: POOL, text: `anyone with ${s.capabilityCode ?? "people.manage"}` });
    // The earlier process stops where someone would check their own appraisal, or their own work.
    // A shared permission needs someone else who holds it.
    const nobody = (s: ApprovalRouteStep, barred: (string | null)[]) => !s.userId && !holders.some((h) => h.code === (s.capabilityCode ?? "people.manage") && !barred.includes(h.userId));
    const problem = !supervisor || supervisor.userId === e.userId ? "no supervisor" : route.hr.userId && [e.userId, supervisor.userId].includes(route.hr.userId) ? "HR would check their own work" : route.final.userId === e.userId && e.userId ? "they would approve their own" : nobody(route.hr, [e.userId, supervisor.userId]) || nobody(route.final, [e.userId]) ? "nobody else holds the permission" : null;
    const today = problem ? null : inTurn([{ id: supervisor!.userId, text: name(supervisor!.userId) }, who(route.hr), who(route.final)]);
    const chosen = chooseWorkflow(org, published, e.id, "appraisal", at);
    const wrong = chosen.status === "FOUND" ? appraisalWorkflowProblem(chosen.graph) : chosen.message;
    const s = chosen.status === "FOUND" && !wrong ? simulate(org, chosen.graph, { requestType: "appraisal", subjectEmployeeId: e.id, initiatorUserId: null, days: null, amount: null, facts: { disagreed: false }, asOf: at }) : null;
    const officers = s?.stages.flatMap((p) => (p.kind === "ASSIGN" && p.stage.selector.kind !== "SUBJECT" ? p.officers.slice(0, Math.max(p.required, 1)) : [])) ?? [];
    const next = s && !s.held ? inTurn(officers.map((o): Who => (o.userId ? { id: o.userId, text: o.capacity === "PRIMARY" ? o.name : `${o.name} (${CAPACITY_LABEL[o.capacity]})` } : { id: POOL, text: `anyone with ${o.capabilityCode}` }))) : null;
    const held = s?.stages.find((p) => p.kind === "HOLD");
    const verdict = judge(today, next, { cover: officers.some((o) => o.onBehalfOf != null || (o.capacity !== "PRIMARY" && o.capacity !== "EMPLOYEE")), consolidated: s?.stages.some((p) => p.kind === "CONSOLIDATE") ?? false });
    const join = (list: Who[]) => list.map((w) => w.text).join(", then ") || "nobody signs";
    return { employeeId: e.id, employee: e.name, number: e.number, request: "Appraisal", today: today ? join(today) : `No route: ${problem}`, next: next ? join(next) : wrong ? `The workflow ${wrong}` : `On hold at ${held?.stage.name ?? "a stage"}`, verdict };
  }));
  const counts: Record<Verdict, number> = { SAME: 0, COVER: 0, ONE_SIGNATURE: 0, DIFFERENT: 0, BLOCKED: 0, NO_ROUTE_EITHER: 0 };
  for (const r of rows) counts[r.verdict] += 1;
  return { routes: rows.length, counts, rows: rows.filter((r) => r.verdict !== "SAME") };
}

export async function openAppraisals(organizationId: string): Promise<{ earlier: number; governed: number }> {
  const open: Prisma.PerformanceAppraisalWhereInput = { roundId: { not: null }, stage: { notIn: ["APPROVED", "CANCELLED"] }, employee: { organizationId } };
  const [earlier, governed] = await Promise.all([prisma.performanceAppraisal.count({ where: { ...open, governed: false } }), prisma.performanceAppraisal.count({ where: { ...open, governed: true } })]);
  return { earlier, governed };
}

export async function switchAppraisals(actor: Actor, input: { to: "GOVERNANCE" | "EARLIER"; acceptDifferences: boolean; reason: string }): Promise<Result> {
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 5) return refuse("Give a short reason. It goes on the record.");
  if (input.to === "GOVERNANCE") {
    const { routes, counts } = await compareAppraisals(actor.organizationId);
    if (routes === 0) return refuse("There are no employees to route.");
    if (counts.NO_ROUTE_EITHER === routes) return refuse("Not switched. Nobody has a complete appraisal route yet.");
    if (counts.BLOCKED) return refuse(`Not switched. ${counts.BLOCKED} ${counts.BLOCKED === 1 ? "route has" : "routes have"} nobody who can sign. Fix these first.`);
    if (counts.DIFFERENT && !input.acceptDifferences) return refuse(`Not switched. ${counts.DIFFERENT} ${counts.DIFFERENT === 1 ? "route goes" : "routes go"} to different officers. Read the list, then confirm it is what you want.`);
  }
  return changing(actor.organizationId, async (tx) => {
    const before = await readEngineSetting(tx, actor.organizationId);
    if (before.appraisalMode === input.to) return refuse("It is already set that way.");
    const after = { ...before, appraisalMode: input.to };
    await saveEngineSetting(tx, actor.organizationId, after);
    await audit(tx, actor, { action: "UPDATE", entityType: "DomainSetting", entityId: WORKFLOW_ENGINE_SETTING_CODE, description: `New appraisals switched from ${before.appraisalMode} to ${input.to}. Reason: ${reason}`, before, after });
    return { ok: true, message: input.to === "GOVERNANCE" ? "Switched. New appraisal rounds use the workflow. Appraisals already open finish as they started." : "Switched back. New appraisal rounds use the earlier process. Appraisals already open here finish here." };
  });
}
