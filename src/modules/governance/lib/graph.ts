/**
 * Workflow Engine: validate and advance a stage graph. Pure.
 *
 * Every transition is open, taken or dead. A stage starts once all its
 * incoming transitions are settled and at least one was taken; it is dead if
 * none was. That one rule gives sequence, parallel work, branches and joins.
 */
import { END, START, isHumanAction, ONLY_SUBJECT_ACTIONS, STAGE_ACTIONS, SUBJECT_ACTIONS, type Condition, type ConditionTest, type Facts, type GraphState, type Stage, type Transition, type WorkflowGraph } from "./model";

export const edgeId = (t: Pick<Transition, "from" | "to">) => `${t.from}>${t.to}`;

/** A counted fact is kept once for each period asked about. */
export const factKey = (test: Pick<ConditionTest, "field" | "months">) => (test.months ? `${test.field}:${test.months}` : test.field);

/** Every test in a condition, those in brackets too. */
export const testsIn = (condition: Condition | null | undefined): ConditionTest[] => (condition ? [...condition.tests, ...(condition.groups ?? []).flatMap(testsIn)] : []);
export const testsOf = (graph: WorkflowGraph): ConditionTest[] => [...graph.stages, ...graph.transitions].flatMap((x) => testsIn(x.condition));

/** Why a test cannot be used yet. Null = it is complete. */
export function testProblem({ op, value, months }: ConditionTest): string | null {
  const number = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const filled = (v: unknown) => v !== null && v !== undefined && v !== "";
  if (months !== undefined && !(Number.isInteger(months) && months >= 1 && months <= 120)) return "count over 1 to 120 months";
  if (op === "between") return Array.isArray(value) && value.length === 2 && value.every(number) ? ((value[0] as number) <= (value[1] as number) ? null : "put the lower number first") : "give both numbers";
  if (op === "in" || op === "notIn") return Array.isArray(value) && value.length > 0 && value.every(filled) ? null : "choose at least one";
  if (Array.isArray(value)) return "choose one value";
  if (op === "eq" || op === "ne") return filled(value) ? null : "give a value";
  return number(value) ? null : "give a number";
}

function testPasses(test: ConditionTest, facts: Facts): boolean {
  const actual = facts[factKey(test)] ?? null;
  const { op, value } = test;
  if (op === "between") return typeof actual === "number" && Array.isArray(value) && typeof value[0] === "number" && typeof value[1] === "number" && actual >= value[0] && actual <= value[1];
  // Like "is not": something unknown is not one of them.
  if (op === "notIn") return Array.isArray(value) && !value.includes(actual);
  if (op === "in") return Array.isArray(value) && value.includes(actual);
  if (Array.isArray(value)) return false;
  if (op === "eq") return actual === value;
  if (op === "ne") return actual !== value;
  // A missing number never satisfies a threshold.
  if (typeof actual !== "number" || typeof value !== "number") return false;
  return op === "gt" ? actual > value : op === "gte" ? actual >= value : op === "lt" ? actual < value : actual <= value;
}

export function conditionPasses(condition: Condition | null, facts: Facts): boolean {
  // Brackets with nothing in them say nothing, so they never decide.
  if (!condition || testsIn(condition).length === 0) return true;
  const answers = [...condition.tests.map((t) => testPasses(t, facts)), ...(condition.groups ?? []).filter((g) => testsIn(g).length).map((g) => conditionPasses(g, facts))];
  return condition.match === "ALL" ? answers.every(Boolean) : answers.some(Boolean);
}

/** A straight line: start, each stage in order, end. */
export function linearGraph(stages: Stage[]): WorkflowGraph {
  const keys = [START, ...stages.map((s) => s.key), END];
  return { version: 1, stages, transitions: keys.slice(1).map((to, i) => ({ from: keys[i]!, to, condition: null, otherwise: false })) };
}

/** Stages in order when the graph is a straight line, else null. */
export function asLinear(graph: WorkflowGraph): Stage[] | null {
  const out: Stage[] = [];
  let current = START;
  while (current !== END) {
    const next = graph.transitions.filter((t) => t.from === current);
    if (next.length !== 1 || next[0]!.condition || out.length > graph.stages.length) return null;
    current = next[0]!.to;
    if (current !== END) {
      const stage = graph.stages.find((s) => s.key === current);
      if (!stage) return null;
      out.push(stage);
    }
  }
  return out.length === graph.stages.length ? out : null;
}

export type GraphIssue = { level: "error" | "warning"; stageKey: string | null; message: string };

export function validateGraph(graph: WorkflowGraph): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const error = (message: string, stageKey: string | null = null) => issues.push({ level: "error", stageKey, message });
  const keys = new Set<string>();
  for (const stage of graph.stages) {
    if (!stage.key || stage.key === START || stage.key === END) error("A stage has no valid key.", stage.key);
    if (keys.has(stage.key)) error("Two stages share a key.", stage.key);
    keys.add(stage.key);
    if (!stage.name.trim()) error("Give every stage a name.", stage.key);
    if (!STAGE_ACTIONS.includes(stage.action)) error(`${stage.name}: unknown action.`, stage.key);
    if (stage.decision.mode === "MINIMUM" && !((stage.decision.count ?? 0) >= 1)) error(`${stage.name}: say how many officers must act.`, stage.key);
    if (isHumanAction(stage.action)) {
      const s = stage.selector;
      const missing =
        (s.kind === "POSITION" && !s.positionId) || (s.kind === "EMPLOYEE" && !s.employeeId) || (s.kind === "USER" && !s.userId) ||
        (s.kind === "GROUP" && !s.groupId) || (s.kind === "CAPABILITY" && !s.capabilityCode) || (s.kind === "CHAIN" && s.positionIds.length === 0);
      if (s.kind === "BETWEEN") error(`${stage.name}: the people in between are only told. Choose who acts.`, stage.key);
      if (missing) error(`${stage.name}: choose who acts.`, stage.key);
      if (s.kind === "SUBJECT" && !SUBJECT_ACTIONS.has(stage.action)) error(`${stage.name}: the employee can assess themselves, respond or acknowledge. They can never approve or decide their own request.`, stage.key);
      if (s.kind !== "SUBJECT" && ONLY_SUBJECT_ACTIONS.has(stage.action)) error(`${stage.name}: only the employee can do this. Choose the employee, or another action.`, stage.key);
      if (stage.fallback && !stage.fallback.includes("PRIMARY")) error(`${stage.name}: the usual officer must stay in the fallback order.`, stage.key);
    }
  }
  const check = (about: string, condition: Condition | null, stageKey: string | null) => {
    for (const problem of new Set(testsIn(condition).flatMap((t) => testProblem(t) ?? []))) error(`${about}: a condition is not finished (${problem}).`, stageKey);
  };
  for (const stage of graph.stages) check(stage.name, stage.condition, stage.key);
  const nodes = new Set([START, END, ...keys]);
  const seen = new Set<string>();
  for (const t of graph.transitions) {
    if (!nodes.has(t.from) || !nodes.has(t.to)) error("A connection points at a stage that does not exist.");
    if (t.from === END || t.to === START) error("Nothing can come before the start or after the end.");
    if (seen.has(edgeId(t))) error("Two connections join the same stages.", t.from);
    seen.add(edgeId(t));
  }
  if (issues.length) return issues;

  const name = (key: string) => graph.stages.find((s) => s.key === key)?.name ?? (key === START ? "Start" : "End");
  for (const t of graph.transitions) check(`${name(t.from)} to ${name(t.to)}`, t.condition, t.from === START ? null : t.from);
  for (const from of nodes) {
    const out = graph.transitions.filter((t) => t.from === from);
    if (from !== END && out.length === 0) error(`${name(from)} leads nowhere.`, from);
    if (out.length && out.every((t) => t.condition) && !out.some((t) => t.otherwise)) error(`${name(from)}: add an "otherwise" path, or a request could get stuck.`, from);
    if (out.filter((t) => t.otherwise).length > 1) error(`${name(from)}: only one path can be "otherwise".`, from);
  }
  const reach = (start: string, forward: boolean) => {
    const found = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const at = queue.pop()!;
      for (const t of graph.transitions) {
        const [a, b] = forward ? [t.from, t.to] : [t.to, t.from];
        if (a === at && !found.has(b)) { found.add(b); queue.push(b); }
      }
    }
    return found;
  };
  const fromStart = reach(START, true);
  const toEnd = reach(END, false);
  for (const key of keys) {
    if (!fromStart.has(key)) error(`${name(key)} is not connected to the start.`, key);
    if (!toEnd.has(key)) error(`${name(key)} never reaches the end.`, key);
  }
  if (topologicalOrder(graph) == null) error("The route goes round in a circle.");
  for (const stage of graph.stages) for (const back of stage.sendBackTo ?? []) {
    const target = graph.stages.find((s) => s.key === back);
    if (!target) error(`${stage.name}: it can be sent back to a stage that no longer exists.`, stage.key);
    else if (!isHumanAction(target.action) || !stagesAfter(graph, back).has(stage.key)) error(`${stage.name}: it can only be sent back to an earlier stage that somebody acts on. "${target.name}" is not one.`, stage.key);
  }
  if (!graph.stages.some((s) => isHumanAction(s.action))) issues.push({ level: "warning", stageKey: null, message: "Nobody acts on these requests. The employee is only notified." });
  else if (!graph.stages.some((s) => s.action === "APPROVE")) issues.push({ level: "warning", stageKey: null, message: "No stage approves, so requests end as acknowledged, not approved." });
  return issues;
}

/** Every stage a request can reach from this one. */
export function stagesAfter(graph: WorkflowGraph, key: string): Set<string> {
  const found = new Set<string>(), queue = [key];
  while (queue.length) {
    const at = queue.pop()!;
    for (const t of graph.transitions) if (t.from === at && t.to !== END && !found.has(t.to)) { found.add(t.to); queue.push(t.to); }
  }
  return found;
}

/** The stages this request will come to after this one, going by its own facts. */
export function stagesAhead(graph: WorkflowGraph, key: string, facts: Facts): Stage[] {
  const found: Stage[] = [], seen = new Set([key]), queue = [key];
  while (queue.length) {
    const at = queue.shift()!, out = graph.transitions.filter((t) => t.from === at);
    const taken = out.filter((t) => !t.otherwise && conditionPasses(t.condition, facts));
    const ways = taken.some((t) => t.condition) ? taken : [...taken, ...out.filter((t) => t.otherwise)];
    for (const { to } of ways) {
      const stage = graph.stages.find((s) => s.key === to);
      if (!stage || seen.has(to)) continue;
      seen.add(to);
      queue.push(to);
      if (conditionPasses(stage.condition, facts)) found.push(stage);
    }
  }
  return found;
}

/**
 * Open an earlier stage again. It and everything after it start a new round;
 * stages beside it keep what they have. Nothing already decided is removed.
 */
export function reopen(graph: WorkflowGraph, before: GraphState, key: string, rounds: Record<string, number>): { state: GraphState; reopened: string[] } {
  const after = stagesAfter(graph, key), reopened = [key, ...after];
  const state: GraphState = { stages: { ...before.stages, [key]: "ACTIVE" }, edges: { ...before.edges }, ended: false, since: { ...before.since } };
  for (const k of after) state.stages[k] = "WAITING";
  for (const t of graph.transitions) if (reopened.includes(t.from)) state.edges[edgeId(t)] = "OPEN";
  for (const k of reopened) state.since![k] = rounds[k] ?? 0;
  return { state, reopened };
}

/** Stage keys in running order, or null when there is a circle. */
export function topologicalOrder(graph: WorkflowGraph): string[] | null {
  const incoming = new Map<string, number>([START, ...graph.stages.map((s) => s.key), END].map((k) => [k, 0]));
  for (const t of graph.transitions) incoming.set(t.to, (incoming.get(t.to) ?? 0) + 1);
  const queue = [...incoming].filter(([, n]) => n === 0).map(([k]) => k);
  const out: string[] = [];
  while (queue.length) {
    const at = queue.shift()!;
    out.push(at);
    for (const t of graph.transitions) {
      if (t.from !== at) continue;
      const left = incoming.get(t.to)! - 1;
      incoming.set(t.to, left);
      if (left === 0) queue.push(t.to);
    }
  }
  return out.length === incoming.size ? out.filter((k) => k !== START && k !== END) : null;
}

export function initialState(graph: WorkflowGraph): GraphState {
  return {
    stages: Object.fromEntries(graph.stages.map((s) => [s.key, "WAITING" as const])),
    edges: Object.fromEntries(graph.transitions.map((t) => [edgeId(t), "OPEN" as const])),
    ended: false,
  };
}

function leave(graph: WorkflowGraph, state: GraphState, from: string, facts: Facts, dead: boolean) {
  const out = graph.transitions.filter((t) => t.from === from);
  if (dead) {
    for (const t of out) state.edges[edgeId(t)] = "DEAD";
    return;
  }
  let conditionalTaken = false;
  for (const t of out) {
    if (t.otherwise) continue;
    const passes = conditionPasses(t.condition, facts);
    if (passes && t.condition) conditionalTaken = true;
    state.edges[edgeId(t)] = passes ? "TAKEN" : "DEAD";
  }
  for (const t of out) if (t.otherwise) state.edges[edgeId(t)] = conditionalTaken ? "DEAD" : "TAKEN";
}

/**
 * Finish the given stages (null = the request was just submitted) and run on
 * as far as possible. Returns a new state and the stages that now start.
 * NOTIFY stages are returned in `started` too; the caller finishes them.
 */
export function advance(
  graph: WorkflowGraph,
  before: GraphState,
  finished: { key: string; status: "DONE" | "SKIPPED" }[] | null,
  facts: Facts,
): { state: GraphState; started: Stage[] } {
  const state: GraphState = { ...before, stages: { ...before.stages }, edges: { ...before.edges } };
  if (finished == null) leave(graph, state, START, facts, false);
  for (const f of finished ?? []) {
    if (state.stages[f.key] !== "ACTIVE") throw new Error(`Stage ${f.key} is not active.`);
    state.stages[f.key] = f.status;
    leave(graph, state, f.key, facts, false);
  }
  const started: Stage[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (const stage of graph.stages) {
      if (state.stages[stage.key] !== "WAITING") continue;
      const incoming = graph.transitions.filter((t) => t.to === stage.key).map((t) => state.edges[edgeId(t)]);
      if (incoming.includes("OPEN")) continue;
      changed = true;
      if (!incoming.includes("TAKEN")) {
        state.stages[stage.key] = "DEAD";
        leave(graph, state, stage.key, facts, true);
      } else if (!conditionPasses(stage.condition, facts)) {
        state.stages[stage.key] = "SKIPPED";
        leave(graph, state, stage.key, facts, false);
      } else {
        state.stages[stage.key] = "ACTIVE";
        started.push(stage);
      }
    }
  }
  const last = graph.transitions.filter((t) => t.to === END).map((t) => state.edges[edgeId(t)]);
  state.ended = !last.includes("OPEN") && last.includes("TAKEN");
  return { state, started };
}

export type Outcome = "APPROVED" | "ACKNOWLEDGED" | "NOTIFIED";

/** An acknowledgement, review or recommendation is never an approval. */
export function finalOutcome(graph: WorkflowGraph, state: GraphState): Outcome {
  const done = graph.stages.filter((s) => state.stages[s.key] === "DONE");
  if (done.some((s) => s.action === "APPROVE")) return "APPROVED";
  return done.some((s) => isHumanAction(s.action)) ? "ACKNOWLEDGED" : "NOTIFIED";
}
