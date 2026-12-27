/** What a change would do, worked out before anything is saved. */
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { USUAL_FACTS } from "@/src/modules/governance/lib/contexts";
import { checkedConditions, type CheckedCondition } from "@/src/modules/governance/lib/explain";
import { CAPACITY_LABEL } from "@/src/modules/governance/lib/authority";
import { ACTION_LABEL, dayFrom, dayNumber, type Facts, type OrgSnapshot, type Rule, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { simulate, type Simulation } from "@/src/modules/governance/lib/plan";
import { checkLines, plannedBy, withLines, type PlannedLine } from "@/src/modules/governance/lib/change-set";
import { scheduledChanges, withLinesOn } from "@/src/modules/governance/data/lines-on";
import { describeScope, resolveRule, subjectScope, wouldCreateReportingLoop } from "@/src/modules/governance/lib/rules";
import { chooseWorkflow, loadPublished, type PublishedTemplates } from "@/src/modules/governance/services/templates";
import { LEAVE_TYPES } from "@/src/modules/governance/services/leave-checks";

export type ProposedChange =
  | { kind: "REPORTING"; positionId: string; reportsToPositionId: string | null }
  /** Several lines at once, on their own day. `changeSetId`: leave that one out of what is already planned. */
  | { kind: "LINES"; lines: PlannedLine[]; on: string; changeSetId?: string }
  | { kind: "RULES"; rules: Pick<Rule, "kind" | "contextCode" | "scopeType" | "scopeId" | "targetPositionId" | "targetUserId" | "templateId" | "isMandatory">[] };

export type Impact = {
  error: string | null;
  changes: { employeeId: string; employee: string; requestType: string; before: string; after: string; worse: boolean }[];
  people: number;
  waiting: number;
};

/** "Maya James > Sam Cole", or why a stage has nobody. */
export function routeText(s: Simulation): string {
  const names = s.stages.flatMap((p) => p.kind === "ASSIGN" ? [p.officers.slice(0, Math.max(p.required, 1)).map((o) => o.name).join(" and ")] : p.kind === "HOLD" ? [`On hold at ${p.stage.name}`] : []);
  return names.join(", then ") || "Nobody needs to sign";
}

export function applyChange(org: OrgSnapshot, change: ProposedChange): OrgSnapshot {
  if (change.kind === "REPORTING") return withLines(org, [change]);
  if (change.kind === "LINES") return withLines(org, change.lines);
  const same = (a: Pick<Rule, "kind" | "contextCode" | "scopeType" | "scopeId" | "isMandatory">, b: typeof a) => a.kind === b.kind && a.contextCode === b.contextCode && a.scopeType === b.scopeType && a.scopeId === b.scopeId && a.isMandatory === b.isMandatory;
  return { ...org, rules: [...org.rules.filter((r) => !change.rules.some((n) => same(r, n))), ...change.rules.map((r, i): Rule => ({ ...r, id: `proposed-${i}`, effectiveFrom: dayFrom(0), effectiveTo: null, endedAt: null }))] };
}

export function compareRoutes(before: OrgSnapshot, after: OrgSnapshot, published: PublishedTemplates, at: Date): Impact["changes"] {
  const changes: Impact["changes"] = [];
  const route = (org: OrgSnapshot, employeeId: string, requestType: string) => {
    const w = chooseWorkflow(org, published, employeeId, requestType, at);
    if (w.status !== "FOUND") return { text: w.message, held: true };
    const s = simulate(org, w.graph, { requestType, subjectEmployeeId: employeeId, days: 5, amount: null, facts: { days: 5 }, asOf: at });
    return { text: routeText(s), held: s.held };
  };
  for (const e of before.employees.values()) {
    if (e.isBoard || !["ACTIVE", "ON_LEAVE"].includes(e.status)) continue;
    for (const requestType of LEAVE_TYPES) {
      const a = route(before, e.id, requestType), b = route(after, e.id, requestType);
      if (a.text !== b.text) changes.push({ employeeId: e.id, employee: e.name, requestType: before.contexts.get(requestType)?.name ?? requestType, before: a.text, after: b.text, worse: b.held && !a.held });
    }
  }
  return changes;
}

export async function previewImpact(organizationId: string, change: ProposedChange): Promise<Impact> {
  let org: OrgSnapshot, published: PublishedTemplates, at = dayFrom(dayNumber(new Date()));
  if (change.kind === "LINES") {
    // Judged on the day it takes effect, after anything already agreed for before then.
    const on = change.on < todayIsoDate() ? todayIsoDate() : change.on;
    at = new Date(`${on}T00:00:00.000Z`);
    const now = await loadForRoutes(organizationId, at);
    published = now.published;
    org = plannedBy(now.org, await scheduledChanges(organizationId, prisma, change.changeSetId), on);
  } else ({ org, published } = await loadForRoutes(organizationId));
  const none = { changes: [], people: 0, waiting: 0 };
  if (change.kind === "REPORTING") {
    if (!org.positions.has(change.positionId) || (change.reportsToPositionId && !org.positions.has(change.reportsToPositionId))) return { ...none, error: "We couldn't find this position. It may have been deleted — refresh the page." };
    if (wouldCreateReportingLoop(org.positions, change.positionId, change.reportsToPositionId)) return { ...none, error: "That would make a circle: the new manager already reports to this position." };
    if (change.reportsToPositionId && !org.positions.get(change.reportsToPositionId)!.isActive) return { ...none, error: "That position is not in use." };
  }
  if (change.kind === "LINES") {
    const problems = checkLines(org, change.lines);
    if (problems.length) return { ...none, error: `${problems.slice(0, 3).map((p) => p.text).join(" ")}${problems.length > 3 ? ` ${problems.length - 3} more can't move either.` : ""}` };
  }
  const changes = compareRoutes(org, applyChange(org, change), published, at);
  const ids = [...new Set(changes.map((c) => c.employeeId))];
  const waiting = await prisma.workflowInstance.count({ where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, subjectEmployeeId: { in: ids } } });
  return { error: null, changes: changes.slice(0, 200), people: ids.length, waiting };
}

export type RouteView = {
  workflow: string | null; version: number | null; outcome: string | null; held: boolean; message: string | null;
  /** The rule that chose the workflow, or the rules that clash. */
  why?: string | null;
  /** Every condition that was tested on the way, and how it came out. */
  conditions?: CheckedCondition[];
  stages: {
    key: string; name: string; action: string; result: "ASSIGN" | "HOLD" | "PASS_OVER" | "NOTIFY" | "CONSOLIDATE" | "NOT_NEEDED"; required: number; round: number; note: string | null;
    /** Who it moves to when nobody answers in time. */
    onward?: { hours: number; /** Null: nobody else can. */ to: string | null } | null;
    officers: { userId: string | null; name: string; positionTitle: string | null; positionId: string | null; capacity: string; capacityLabel: string; onBehalfOf: string | null; reference: string | null }[];
    trace: { step: string; officer: string | null; ok: boolean; note: string }[];
  }[];
};

export function describeSimulation(graph: WorkflowGraph, s: Simulation): RouteView["stages"] {
  return [
    ...s.stages.map((p): RouteView["stages"][number] => ({
      key: p.stage.key, name: p.stage.name, action: ACTION_LABEL[p.stage.action], result: p.kind, round: p.round, required: p.kind === "ASSIGN" ? p.required : 0,
      note: "reason" in p ? p.reason : p.kind === "CONSOLIDATE" ? `${p.officer.name} already signed this at an earlier stage. That signature is used.` : null,
      officers: "officers" in p || "officer" in p ? ("officers" in p ? p.officers : [p.officer]).map((o) => ({ userId: o.userId, name: o.name, positionTitle: o.positionTitle, positionId: o.positionId, capacity: o.capacity, capacityLabel: CAPACITY_LABEL[o.capacity], onBehalfOf: o.onBehalfOf?.name ?? null, reference: o.authorityReference })) : [],
      trace: "trace" in p ? p.trace : [],
      ...(p.onward && p.stage.escalateAfterHours != null ? { onward: { hours: p.stage.escalateAfterHours, to: p.onward.kind === "ASSIGN" ? p.onward.officers.slice(0, Math.max(p.onward.required, 1)).map((o) => o.name).join(" and ") : null } } : {}),
    })),
    ...graph.stages.filter((x) => s.skippedStageKeys.includes(x.key)).map((x): RouteView["stages"][number] => ({ key: x.key, name: x.name, action: ACTION_LABEL[x.action], result: "NOT_NEEDED", round: 0, required: 0, note: "Its condition is not met for this request.", officers: [], trace: [] })),
  ];
}

/** Stages signed by anyone with a permission need its holders loaded, or they look as if nobody could sign. */
const permissionsNamed = (graphs: readonly WorkflowGraph[]) => graphs.flatMap((g) => g.stages.flatMap((s) => (s.selector.kind === "CAPABILITY" ? [s.selector.capabilityCode] : [])));

/** Everything needed to work out routes on the published workflows. */
export async function loadForRoutes(organizationId: string, asOf?: Date | null) {
  const published = await loadPublished(organizationId);
  return { published, org: await loadOrgSnapshot(organizationId, { asOf: asOf ?? undefined, capabilityCodes: permissionsNamed([...published.values()].map((p) => p.graph)) }) };
}

export type SimulationInput = { employeeId: string; requestType: string; days?: number | null; amount?: number | null; asOf?: Date | null; facts?: Facts; graph?: WorkflowGraph | null };

/** The simulator. It only reads, and uses the resolver live requests use. */
export async function simulateRequest(organizationId: string, input: SimulationInput): Promise<RouteView> {
  const { org: loaded, published } = input.graph
    ? { org: await loadOrgSnapshot(organizationId, { asOf: input.asOf ?? undefined, capabilityCodes: permissionsNamed([input.graph]) }), published: new Map() as PublishedTemplates }
    : await loadForRoutes(organizationId, input.asOf);
  const org = input.asOf ? await withLinesOn(loaded, input.asOf.toISOString().slice(0, 10)) : loaded;
  return simulateOn(org, published, input);
}

/** The same on what is already loaded, so many people cost no more reading than one. */
export function simulateOn(org: OrgSnapshot, published: PublishedTemplates, input: SimulationInput): RouteView {
  const at = dayFrom(dayNumber(input.asOf ?? new Date()));
  const employee = org.employees.get(input.employeeId);
  const none = { workflow: null, version: null, outcome: null, held: false, stages: [] };
  if (!employee) return { ...none, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  let graph = input.graph ?? null, workflow: string | null = null, version: number | null = null, why: string | null = null;
  if (!graph) {
    const chosen = chooseWorkflow(org, published, employee.id, input.requestType, at);
    const rule = resolveRule(org, { kind: "WORKFLOW", contextCode: input.requestType, scope: subjectScope(org, employee.id), at });
    const say = (r: Rule) => `${published.get(r.templateId ?? "")?.name ?? "A workflow"} for ${describeScope(org, r.scopeType, r.scopeId)} (${org.contexts.get(r.contextCode)?.name ?? r.contextCode})`;
    why = rule.status === "FOUND" ? `Chosen by the rule: ${say(rule.match.rule)}.` : rule.status === "CONFLICT" ? `These clash: ${rule.matches.map((m) => say(m.rule)).join("; ")}.` : null;
    if (chosen.status !== "FOUND") return { ...none, message: chosen.message, why };
    ({ graph, name: workflow, version } = chosen);
  }
  const days = input.days ?? 5;
  const facts: Facts = { days, amount: input.amount ?? null, leaveCategory: input.requestType.startsWith("leave.") ? input.requestType.split(".")[1]!.toUpperCase() : null, employmentType: employee.employmentType, managementLevel: org.positions.get(employee.positionId ?? "")?.managementLevel ?? null, ...USUAL_FACTS, subjectIsOfficer: [...org.positions.values()].some((p) => p.reportsToPositionId != null && p.reportsToPositionId === employee.positionId), ...input.facts };
  const s = simulate(org, graph, { requestType: input.requestType, subjectEmployeeId: employee.id, initiatorUserId: employee.userId, days, amount: input.amount ?? null, facts, asOf: at });
  return { workflow, version, outcome: s.outcome, held: s.held, message: null, why, conditions: checkedConditions(graph, s, facts), stages: describeSimulation(graph, s) };
}

export type RouteSummary = { employeeId: string; text: string; state: "OK" | "HELD" | "NONE" };

/** The same request for many people, from one reading of the organisation. */
export async function routesFor(organizationId: string, employeeIds: readonly string[], input: Omit<SimulationInput, "employeeId" | "graph">): Promise<RouteSummary[]> {
  const { org: loaded, published } = await loadForRoutes(organizationId, input.asOf);
  const org = input.asOf ? await withLinesOn(loaded, input.asOf.toISOString().slice(0, 10)) : loaded;
  return employeeIds.filter((id) => org.employees.has(id)).map((employeeId): RouteSummary => {
    const r = simulateOn(org, published, { ...input, employeeId });
    if (r.message) return { employeeId, text: r.message, state: "NONE" };
    const names = r.stages.flatMap((s) => (s.result === "ASSIGN" ? [s.officers.slice(0, Math.max(s.required, 1)).map((o) => o.name).join(" and ")] : s.result === "HOLD" ? [`on hold at ${s.name}`] : []));
    const said = names.join(", then ") || "Nobody needs to sign";
    return { employeeId, text: said[0]!.toUpperCase() + said.slice(1), state: r.held ? "HELD" : "OK" };
  });
}
