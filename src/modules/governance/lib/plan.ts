/**
 * Moves a request on: which stages start, who gets them, what is passed
 * over. Pure, and the only place this is decided: live requests and the
 * simulator both call `runOn`.
 */
import { resolveStage, type Officer, type StageResolution, type TraceStep } from "./authority";
import { contextChain } from "./rules";
import { advance, finalOutcome, initialState, reopen, stagesAhead, type Outcome } from "./graph";
import type { GraphState, OrgSnapshot, RequestContext, Stage, StageAction, WorkflowGraph } from "./model";

/** Someone who already has a part in this request. */
export type Party = { userId: string; stageKey: string; decided: boolean };

export type StagePlan =
  | { kind: "ASSIGN"; stage: Stage; officers: Officer[]; required: number; trace: TraceStep[]; duplicateOf: string | null }
  | { kind: "HOLD"; stage: Stage; reason: string; trace: TraceStep[] }
  /** `approver`: the one who approves this same request, so was not asked for a lesser part as well. */
  | { kind: "PASS_OVER"; stage: Stage; reason: string; trace: TraceStep[]; approver?: Officer }
  /** The same officer already took the same action. Their earlier signature stands. */
  | { kind: "CONSOLIDATE"; stage: Stage; officer: Officer; earlierStageKey: string; trace: TraceStep[] }
  | { kind: "NOTIFY"; stage: Stage };

export type RunResult = { state: GraphState; plans: StagePlan[]; outcome: Outcome | null };

const stageOf = (graph: WorkflowGraph, key: string) => graph.stages.find((s) => s.key === key);

/** People an independent review rules out, and who reviewed independently. */
export function excludedFor(graph: WorkflowGraph, stage: Stage, parties: Party[]): Set<string> {
  const others = parties.filter((p) => p.stageKey !== stage.key);
  return new Set((stage.independent ? others : others.filter((p) => stageOf(graph, p.stageKey)?.independent)).map((p) => p.userId));
}

/** An appraisal's supervisor rates, sets the finals and signs. Those are parts of one job, not one signature given twice. */
const APPRAISAL_PARTS: ReadonlySet<string> = new Set(["EVALUATE", "MODERATE", "PLAN", "ACKNOWLEDGE", "RECORD"]);
const partOfOneJob = (org: OrgSnapshot, stage: Stage, request: RequestContext) => APPRAISAL_PARTS.has(stage.action) && contextChain(org.contexts, request.requestType).includes("appraisal");

/** Parts that say nothing an approval does not say. Verifying, processing and the like are work of their own. */
const LESSER: ReadonlySet<StageAction> = new Set(["ACKNOWLEDGE", "RECOMMEND", "REVIEW", "CONSULT"]);
const isLesser = (stage: Stage) => LESSER.has(stage.action) && !stage.independent && !stage.needsNote && !stage.needsDocument && stage.decision.mode === "ANY";

/** The one person who approves at each approval still to come. A group or a permission is nobody in particular. */
function approvalsAhead(org: OrgSnapshot, graph: WorkflowGraph, stage: Stage, request: RequestContext): Officer[] {
  return stagesAhead(graph, stage.key, request.facts).filter((s) => s.action === "APPROVE").flatMap((s) => {
    const r = resolveStage(org, s, request);
    return r.status === "RESOLVED" && r.officers.length === 1 && r.officers[0]!.userId ? r.officers : [];
  });
}

/** Everyone this request goes to for approval, at any stage. */
export function approversOf(org: OrgSnapshot, graph: WorkflowGraph, request: RequestContext): Set<string> {
  return new Set(graph.stages.filter((s) => s.action === "APPROVE").flatMap((s) => {
    const r = resolveStage(org, s, request);
    return r.status === "RESOLVED" ? r.officers.flatMap((o) => o.userId ?? []) : [];
  }));
}

export function planStage(org: OrgSnapshot, graph: WorkflowGraph, stage: Stage, request: RequestContext, parties: Party[], alsoExclude: ReadonlySet<string> = new Set()): StagePlan {
  if (stage.action === "NOTIFY") return { kind: "NOTIFY", stage };
  const excluded = new Set([...excludedFor(graph, stage, parties), ...alsoExclude]);
  const asPlan = (r: StageResolution, duplicateOf: string | null): StagePlan =>
    r.status === "RESOLVED" ? { kind: "ASSIGN", stage, officers: r.officers, required: r.required, trace: r.trace, duplicateOf }
    : { kind: r.status === "HELD" ? "HOLD" : "PASS_OVER", stage, reason: r.reason, trace: r.trace };

  const first = resolveStage(org, stage, request, excluded);
  // The employee's own part is never merged with anyone's signature, nor given to someone else.
  if (stage.selector.kind === "SUBJECT") return asPlan(first, null);
  if (first.status !== "RESOLVED" || first.officers.length !== 1) return asPlan(first, null);
  if (partOfOneJob(org, stage, request)) return asPlan(first, null);
  const officer = first.officers[0]!;
  // One person, one step: whoever approves it is not first asked to acknowledge it.
  if (org.policy.duplicateOfficer === "CONSOLIDATE" && first.atTop && !officer.userId && isLesser(stage)) {
    // Whoever manages these decides for the person at the top, once.
    const later = stagesAhead(graph, stage.key, request.facts).find((s) => s.action === "APPROVE" && resolveStage(org, s, request).status === "RESOLVED");
    if (later) return { kind: "PASS_OVER", stage, reason: `Decided once, at "${later.name}".`, trace: first.trace };
  }
  if (org.policy.duplicateOfficer === "CONSOLIDATE" && officer.userId && isLesser(stage) && !contextChain(org.contexts, request.requestType).includes("appraisal")) {
    const approver = approvalsAhead(org, graph, stage, request).find((o) => o.userId === officer.userId);
    if (approver) return { kind: "PASS_OVER", stage, reason: `${approver.name} approves this request, so is asked once.`, trace: first.trace, approver };
  }
  const earlier = parties.find((p) => p.userId === officer.userId && p.stageKey !== stage.key);
  if (!officer.userId || !earlier) return asPlan(first, null);

  const policy = org.policy.duplicateOfficer;
  if (policy === "HOLD") return { kind: "HOLD", stage, reason: `${officer.name} already has another stage of this request.`, trace: first.trace };
  if (policy === "DIFFERENT_OFFICER") {
    return asPlan(resolveStage(org, stage, request, new Set([...excluded, ...parties.filter((p) => p.stageKey !== stage.key).map((p) => p.userId)])), null);
  }
  const same = parties.find((p) => p.decided && p.userId === officer.userId && (stageOf(graph, p.stageKey)?.action === stage.action || (isLesser(stage) && stageOf(graph, p.stageKey)?.action === "APPROVE")));
  // Two capacities are two signatures, so cover is never merged into it.
  if (policy === "CONSOLIDATE" && same && officer.onBehalfOf == null) return { kind: "CONSOLIDATE", stage, officer, earlierStageKey: same.stageKey, trace: first.trace };
  return asPlan(first, earlier.stageKey);
}

export function runOn(
  org: OrgSnapshot,
  graph: WorkflowGraph,
  before: GraphState | null,
  finished: { key: string; status: "DONE" | "SKIPPED" }[] | null,
  request: RequestContext,
  parties: Party[],
): RunResult {
  const plans: StagePlan[] = [];
  const known = [...parties];
  let step = advance(graph, before ?? initialState(graph), before ? finished : null, request.facts);
  for (;;) {
    const done: { key: string; status: "DONE" | "SKIPPED" }[] = [];
    for (const stage of step.started) {
      const plan = planStage(org, graph, stage, request, known);
      plans.push(plan);
      if (plan.kind === "ASSIGN") for (const o of plan.officers) if (o.userId) known.push({ userId: o.userId, stageKey: stage.key, decided: false });
      if (plan.kind === "NOTIFY" || plan.kind === "CONSOLIDATE") done.push({ key: stage.key, status: "DONE" });
      if (plan.kind === "PASS_OVER") done.push({ key: stage.key, status: "SKIPPED" });
    }
    if (done.length === 0) return { state: step.state, plans, outcome: step.state.ended ? finalOutcome(graph, step.state) : null };
    step = advance(graph, step.state, done, request.facts);
  }
}

/** Send a request back: the earlier stage opens again and is planned as if new. */
export function reopenOn(org: OrgSnapshot, graph: WorkflowGraph, before: GraphState, key: string, request: RequestContext, parties: Party[], rounds: Record<string, number>): RunResult & { reopened: string[] } {
  const { state, reopened } = reopen(graph, before, key, rounds);
  // It is asked again, so a signature given elsewhere does not answer for it.
  const known = parties.filter((p) => !reopened.includes(p.stageKey) || p.stageKey === key).map((p) => ({ ...p, decided: false }));
  const plan = planStage(org, graph, stageOf(graph, key)!, request, known);
  if (plan.kind !== "PASS_OVER") return { state, plans: [plan], outcome: null, reopened };
  const next = runOn(org, graph, state, [{ key, status: "SKIPPED" }], request, parties);
  return { ...next, plans: [plan, ...next.plans], reopened };
}

export type SimulatedStage = StagePlan & { round: number; /** Who gets it when the first officer has not answered in time. */ onward?: StagePlan };
export type Simulation = { stages: SimulatedStage[]; skippedStageKeys: string[]; outcome: Outcome | null; held: boolean };

/** Walk a whole request, assuming each stage is completed by its officers. */
export function simulate(org: OrgSnapshot, graph: WorkflowGraph, request: RequestContext): Simulation {
  const parties: Party[] = [];
  const stages: SimulatedStage[] = [];
  let run = runOn(org, graph, null, null, request, parties);
  let round = 1;
  for (; round <= graph.stages.length + 1; round += 1) {
    stages.push(...run.plans.map((p): SimulatedStage => {
      if (p.kind !== "ASSIGN" || p.stage.escalateAfterHours == null || p.stage.selector.kind === "SUBJECT") return { ...p, round };
      const asked = new Set(p.officers.flatMap((o) => o.userId ?? []));
      return { ...p, round, onward: planStage(org, graph, p.stage, request, parties, asked) };
    }));
    const assigned = run.plans.filter((p) => p.kind === "ASSIGN");
    // A held stage is shown, then treated as settled so the rest can be seen.
    const held = run.plans.filter((p) => p.kind === "HOLD");
    if (run.outcome || assigned.length + held.length === 0) break;
    for (const p of assigned) for (const o of p.officers.slice(0, p.required)) if (o.userId) parties.push({ userId: o.userId, stageKey: p.stage.key, decided: true });
    run = runOn(org, graph, run.state, [...assigned, ...held].map((p) => ({ key: p.stage.key, status: "DONE" as const })), request, parties);
  }
  return {
    stages,
    skippedStageKeys: graph.stages.filter((s) => ["DEAD", "SKIPPED", "WAITING"].includes(run.state.stages[s.key]!) && !stages.some((p) => p.stage.key === s.key)).map((s) => s.key),
    outcome: run.outcome,
    held: stages.some((s) => s.kind === "HOLD"),
  };
}
