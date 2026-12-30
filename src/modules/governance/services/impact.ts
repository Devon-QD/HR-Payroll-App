/** What a change would do, worked out before anything is saved. */
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { fieldsFor, appraisalKinds, leaveKinds, otherKinds, USUAL_FACTS } from "@/src/modules/governance/lib/contexts";
import { checkedConditions, type CheckedCondition } from "@/src/modules/governance/lib/explain";
import { baseFacts } from "@/src/modules/governance/lib/facts";
import { testsOf } from "@/src/modules/governance/lib/graph";
import { CAPACITY_LABEL, MANAGER_CODES } from "@/src/modules/governance/lib/authority";
import { ACTION_LABEL, dayFrom, dayNumber, type Facts, type OrgSnapshot, type Rule, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { simulate, type Simulation } from "@/src/modules/governance/lib/plan";
import { checkLines, plannedBy, withLines, type PlannedLine } from "@/src/modules/governance/lib/change-set";
import { scheduledChanges, withLinesOn } from "@/src/modules/governance/data/lines-on";
import { describeScope, resolveRule, subjectScope, wouldCreateReportingLoop } from "@/src/modules/governance/lib/rules";
import { chooseWorkflow, loadPublished, type PublishedTemplates } from "@/src/modules/governance/services/templates";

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

/** A workflow asks which leave type it is, so each type can come out differently. */
const asksLeaveType = (published: PublishedTemplates) => [...published.values()].some((p) => testsOf(p.graph).some((t) => t.field === "leaveType"));

export function compareRoutes(before: OrgSnapshot, after: OrgSnapshot, published: PublishedTemplates, at: Date, publishedAfter: PublishedTemplates = published): Impact["changes"] {
  const changes: Impact["changes"] = [];
  const kinds = [...new Set([...leaveKinds(before, asksLeaveType(published) || asksLeaveType(publishedAfter)), ...leaveKinds(after), ...appraisalKinds(before), ...appraisalKinds(after), ...otherKinds(before), ...otherKinds(after)])];
  const route = (org: OrgSnapshot, workflows: PublishedTemplates, employeeId: string, requestType: string) => {
    const w = chooseWorkflow(org, workflows, employeeId, requestType, at);
    if (w.status !== "FOUND") return { text: w.message, held: true };
    const known = { requestType, subjectEmployeeId: employeeId, days: 5, amount: null, asOf: at };
    const s = simulate(org, w.graph, { ...known, facts: { ...baseFacts(org, known), ...USUAL_FACTS } });
    return { text: routeText(s), held: s.held };
  };
  for (const e of before.employees.values()) {
    if (e.isBoard || !["ACTIVE", "ON_LEAVE"].includes(e.status)) continue;
    for (const requestType of kinds) {
      const a = route(before, published, e.id, requestType), b = route(after, publishedAfter, e.id, requestType);
      if (a.text !== b.text) changes.push({ employeeId: e.id, employee: e.name, requestType: before.contexts.get(requestType)?.name ?? requestType, before: a.text, after: b.text, worse: b.held && !a.held });
    }
  }
  return changes;
}

/** Someone whose request nobody could sign, even with everyone at work. */
export type Stranded = { employeeId: string; employee: string; requestType: string; reason: string };

/** `templateId`: only where that workflow is the one used. Absences are left out: they pass, and cover is arranged for them. */
export function strandedPeople(org: OrgSnapshot, published: PublishedTemplates, at: Date, templateId?: string): Stranded[] {
  const out: Stranded[] = [], kinds = [...leaveKinds(org, asksLeaveType(published)), ...appraisalKinds(org), ...otherKinds(org)];
  for (const e of org.employees.values()) {
    if (e.isBoard || !["ACTIVE", "ON_LEAVE"].includes(e.status)) continue;
    for (const requestType of kinds) {
      const w = chooseWorkflow(org, published, e.id, requestType, at);
      if (w.status !== "FOUND" || (templateId && w.templateId !== templateId)) continue;
      const known = { requestType, subjectEmployeeId: e.id, days: 5, amount: null, asOf: at, ignoreAway: true };
      const stuck = simulate(org, w.graph, { ...known, facts: { ...baseFacts(org, known), ...USUAL_FACTS } }).stages.find((s) => s.kind === "HOLD");
      if (stuck?.kind === "HOLD") out.push({ employeeId: e.id, employee: e.name, requestType: org.contexts.get(requestType)?.name ?? requestType, reason: stuck.reason });
    }
  }
  return out;
}

/**
 * Why this may not go live, or null. It may when it only helps: the same
 * people were stuck already, and now fewer are.
 */
export function strandedRefusal(after: readonly Stranded[], before: readonly Stranded[]): string | null {
  if (!after.length) return null;
  const key = (s: Stranded) => `${s.employeeId}|${s.requestType}`, was = new Set(before.map(key));
  if (after.length < before.length && after.every((s) => was.has(key(s)))) return null;
  const people = [...new Set(after.map((s) => s.employee))];
  const names = people.length > 3 ? `${people.slice(0, 3).join(", ")} and ${people.length - 3} more` : people.join(", ");
  return `Nobody could sign for ${names}. ${after[0]!.requestType}: ${after[0]!.reason}`;
}

/** The same check for a rule that gives people another workflow or officer. */
export async function rulesRefusal(organizationId: string, change: Extract<ProposedChange, { kind: "RULES" }>): Promise<string | null> {
  const { org, published } = await loadForRoutes(organizationId), at = dayFrom(dayNumber(new Date()));
  return strandedRefusal(strandedPeople(applyChange(org, change), published, at), strandedPeople(org, published, at));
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
      ...(p.onward && p.stage.escalateAfterHours != null ? { onward: { hours: p.stage.escalateAfterHours, to: p.onward.kind === "ASSIGN" ? p.onward.officers.slice(0, Math.max(p.onward.required, 1)).map((o) => o.name).join(" and ") : p.onward.kind === "PASS_OVER" ? (p.onward.approver?.name ?? null) : null } } : {}),
    })),
    ...graph.stages.filter((x) => s.skippedStageKeys.includes(x.key)).map((x): RouteView["stages"][number] => ({ key: x.key, name: x.name, action: ACTION_LABEL[x.action], result: "NOT_NEEDED", round: 0, required: 0, note: "Its condition is not met for this request.", officers: [], trace: [] })),
  ];
}

/** Who a new version of a workflow would change, before it is published. */
export type PublishImpact = Pick<Impact, "changes" | "people" | "waiting"> & {
  /** People whose leave this workflow handles on that day. */
  covered: number;
  /** Kinds of request it is chosen for. Leave routes can be compared person by person. */
  uses: string[];
  /** People nobody could sign for. `refusal` says why that stops it. */
  stranded: Stranded[];
  refusal: string | null;
  /** The kind of request it becomes the policy for once someone has checked it. */
  thenUseFor?: string;
};

export async function previewPublish(organizationId: string, templateId: string, graph: WorkflowGraph, on?: Date | null): Promise<PublishImpact> {
  const at = dayFrom(dayNumber(on ?? new Date()));
  const published = await loadPublished(organizationId);
  const loaded = await loadOrgSnapshot(organizationId, { asOf: at, capabilityCodes: permissionsNamed([...[...published.values()].map((p) => p.graph), graph]) });
  const org = await withLinesOn(loaded, at.toISOString().slice(0, 10));
  const now = published.get(templateId);
  const after: PublishedTemplates = new Map([...published, [templateId, { definitionId: now?.definitionId ?? "", name: now?.name ?? "", version: null, graph }]]);
  const changes = compareRoutes(org, org, published, at, after);
  const stranded = strandedPeople(org, after, at, templateId);
  const kinds = [...leaveKinds(org), ...appraisalKinds(org), ...otherKinds(org)];
  const covered = [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status) && kinds.some((k) => { const w = chooseWorkflow(org, after, e.id, k, at); return w.status === "FOUND" && w.templateId === templateId; }));
  const definitions = await prisma.workflowDefinition.findMany({ where: { organizationId, sourceType: "TEMPLATE", sourceKey: templateId }, select: { id: true } });
  const waiting = await prisma.workflowInstance.count({ where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, definitionId: { in: definitions.map((d) => d.id) } } });
  const uses = [...new Set(org.rules.filter((r) => r.kind === "WORKFLOW" && r.templateId === templateId && !r.endedAt && (!r.effectiveTo || r.effectiveTo >= at)).map((r) => org.contexts.get(r.contextCode)?.name ?? r.contextCode))];
  return { changes: changes.slice(0, 200), people: new Set(changes.map((c) => c.employeeId)).size, waiting, covered: covered.length, uses, stranded: stranded.slice(0, 100), refusal: strandedRefusal(stranded, strandedPeople(org, published, at, templateId)) };
}

/** Stages signed by anyone with a permission need its holders loaded, or they look as if nobody could sign. */
const permissionsNamed = (graphs: readonly WorkflowGraph[]) => [...MANAGER_CODES, ...graphs.flatMap((g) => g.stages.flatMap((s) => (s.selector.kind === "CAPABILITY" ? [s.selector.capabilityCode] : [])))];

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
  const known = { requestType: input.requestType, subjectEmployeeId: employee.id, initiatorUserId: employee.userId, days, amount: input.amount ?? null, asOf: at };
  const facts: Facts = { ...USUAL_FACTS, consecutiveDays: days, ...baseFacts(org, known), ...input.facts };
  const s = simulate(org, graph, { ...known, facts });
  return { workflow, version, outcome: s.outcome, held: s.held, message: null, why, conditions: checkedConditions(graph, s, facts, fieldsFor(org)), stages: describeSimulation(graph, s) };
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
