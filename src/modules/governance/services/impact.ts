/** What a change would do, worked out before anything is saved. */
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { CAPACITY_LABEL } from "@/src/modules/governance/lib/authority";
import { ACTION_LABEL, dayFrom, dayNumber, type Facts, type OrgSnapshot, type Rule, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { simulate, type Simulation } from "@/src/modules/governance/lib/plan";
import { checkLines, plannedBy, withLines, type PlannedLine } from "@/src/modules/governance/lib/change-set";
import { scheduledChanges, withLinesOn } from "@/src/modules/governance/data/lines-on";
import { wouldCreateReportingLoop } from "@/src/modules/governance/lib/rules";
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
  let org: OrgSnapshot, at = dayFrom(dayNumber(new Date()));
  if (change.kind === "LINES") {
    // Judged on the day it takes effect, after anything already agreed for before then.
    const on = change.on < todayIsoDate() ? todayIsoDate() : change.on;
    at = new Date(`${on}T00:00:00.000Z`);
    org = plannedBy(await loadOrgSnapshot(organizationId, { asOf: at }), await scheduledChanges(organizationId, prisma, change.changeSetId), on);
  } else org = await loadOrgSnapshot(organizationId);
  const none = { changes: [], people: 0, waiting: 0 };
  if (change.kind === "REPORTING") {
    if (!org.positions.has(change.positionId) || (change.reportsToPositionId && !org.positions.has(change.reportsToPositionId))) return { ...none, error: "We couldn't find this position. It may have been deleted — refresh the page." };
    if (wouldCreateReportingLoop(org.positions, change.positionId, change.reportsToPositionId)) return { ...none, error: "That would make a circle: the new manager already reports to this position." };
    if (change.reportsToPositionId && !org.positions.get(change.reportsToPositionId)!.isActive) return { ...none, error: "That position is not in use." };
  }
  if (change.kind === "LINES") {
    const problems = checkLines(org, change.lines);
    if (problems.length) return { ...none, error: problems.map((p) => p.text).join(" ") };
  }
  const published = await loadPublished(organizationId);
  const changes = compareRoutes(org, applyChange(org, change), published, at);
  const ids = [...new Set(changes.map((c) => c.employeeId))];
  const waiting = await prisma.workflowInstance.count({ where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, subjectEmployeeId: { in: ids } } });
  return { error: null, changes: changes.slice(0, 200), people: ids.length, waiting };
}

export type RouteView = {
  workflow: string | null; version: number | null; outcome: string | null; held: boolean; message: string | null;
  stages: {
    key: string; name: string; action: string; result: "ASSIGN" | "HOLD" | "PASS_OVER" | "NOTIFY" | "CONSOLIDATE" | "NOT_NEEDED"; required: number; round: number; note: string | null;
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
    })),
    ...graph.stages.filter((x) => s.skippedStageKeys.includes(x.key)).map((x): RouteView["stages"][number] => ({ key: x.key, name: x.name, action: ACTION_LABEL[x.action], result: "NOT_NEEDED", round: 0, required: 0, note: "Its condition is not met for this request.", officers: [], trace: [] })),
  ];
}

export type SimulationInput = { employeeId: string; requestType: string; days?: number | null; amount?: number | null; asOf?: Date | null; facts?: Facts; graph?: WorkflowGraph | null };

/** The simulator. It only reads, and uses the resolver live requests use. */
export async function simulateRequest(organizationId: string, input: SimulationInput): Promise<RouteView> {
  const loaded = await loadOrgSnapshot(organizationId, { asOf: input.asOf ?? undefined, capabilityCodes: input.graph?.stages.flatMap((s) => (s.selector.kind === "CAPABILITY" ? [s.selector.capabilityCode] : [])) });
  const org = input.asOf ? await withLinesOn(loaded, input.asOf.toISOString().slice(0, 10)) : loaded;
  return simulateOn(org, input.graph || !org.employees.has(input.employeeId) ? new Map() : await loadPublished(organizationId), input);
}

/** The same on what is already loaded, so many people cost no more reading than one. */
export function simulateOn(org: OrgSnapshot, published: PublishedTemplates, input: SimulationInput): RouteView {
  const at = dayFrom(dayNumber(input.asOf ?? new Date()));
  const employee = org.employees.get(input.employeeId);
  const none = { workflow: null, version: null, outcome: null, held: false, stages: [] };
  if (!employee) return { ...none, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  let graph = input.graph ?? null, workflow: string | null = null, version: number | null = null;
  if (!graph) {
    const chosen = chooseWorkflow(org, published, employee.id, input.requestType, at);
    if (chosen.status !== "FOUND") return { ...none, message: chosen.message };
    ({ graph, name: workflow, version } = chosen);
  }
  const days = input.days ?? 5;
  const facts: Facts = { days, amount: input.amount ?? null, leaveCategory: input.requestType.startsWith("leave.") ? input.requestType.slice(6).toUpperCase() : null, employmentType: employee.employmentType, managementLevel: org.positions.get(employee.positionId ?? "")?.managementLevel ?? null, hasDocument: false, isPaid: true, overlapping: 0, belowMinimumStaffing: false, subjectIsOfficer: false, noticeDays: 14, ...input.facts };
  const s = simulate(org, graph, { requestType: input.requestType, subjectEmployeeId: employee.id, initiatorUserId: employee.userId, days, amount: input.amount ?? null, facts, asOf: at });
  return { workflow, version, outcome: s.outcome, held: s.held, message: null, stages: describeSimulation(graph, s) };
}
