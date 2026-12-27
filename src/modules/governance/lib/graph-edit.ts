/** Edits the Studio makes to a stage graph. Pure: each returns a new graph. */
import { asLinear, edgeId, linearGraph } from "./graph";
import { END, START, type Condition, type Stage, type StageAction, type StageSelector, type Transition, type WorkflowGraph } from "./model";

export function newStage(graph: WorkflowGraph, over: Partial<Stage> = {}): Stage {
  let n = graph.stages.length + 1;
  while (graph.stages.some((s) => s.key === `stage${n}`)) n += 1;
  return { key: `stage${n}`, name: "Approval", action: "APPROVE", selector: { kind: "RELATIONSHIP", contextCode: null, level: 1 }, decision: { mode: "ANY" }, mandatory: true, independent: false, condition: null, fallback: null, reminderAfterHours: 48, escalateAfterHours: null, notifyEmployee: false, ...over };
}
const link = (from: string, to: string, condition: Condition | null = null, otherwise = false): Transition => ({ from, to, condition, otherwise });
const unique = (list: Transition[]) => list.filter((t, i) => t.from !== t.to && list.findIndex((x) => edgeId(x) === edgeId(t)) === i);

/** Put a stage on the arrow between two others. The arrow's condition stays in front of it. */
export function insertOn(graph: WorkflowGraph, edge: { from: string; to: string }, stage: Stage): WorkflowGraph {
  const at = graph.transitions.findIndex((t) => t.from === edge.from && t.to === edge.to);
  if (at < 0) return graph;
  const before = graph.stages.findIndex((s) => s.key === edge.to);
  const stages = [...graph.stages];
  stages.splice(before < 0 ? stages.length : before, 0, stage);
  return { ...graph, stages, transitions: graph.transitions.flatMap((t, i) => (i === at ? [{ ...t, to: stage.key }, link(stage.key, edge.to)] : [t])) };
}

/** A second stage that runs beside this one. Both must finish. */
export function addBeside(graph: WorkflowGraph, key: string, stage: Stage): WorkflowGraph {
  return { ...graph, stages: [...graph.stages, stage], transitions: [...graph.transitions, ...graph.transitions.flatMap((t) => [...(t.to === key ? [{ ...t, to: stage.key, otherwise: false }] : []), ...(t.from === key ? [{ ...t, from: stage.key }] : [])])] };
}

/** What came before now leads to what came after. */
export function removeStage(graph: WorkflowGraph, key: string): WorkflowGraph {
  const before = graph.transitions.filter((t) => t.to === key), after = graph.transitions.filter((t) => t.from === key);
  const rest = graph.transitions.filter((t) => t.to !== key && t.from !== key);
  const joined = before.flatMap((b) => after.map((a) => link(b.from, a.to, b.condition ?? a.condition, b.otherwise || a.otherwise)));
  // A stage beside the removed one already makes the connection.
  const others = (t: Transition) => rest.some((r) => r.from === t.from) && rest.some((r) => r.to === t.to) && reaches(rest, t.from, t.to);
  return { ...graph, stages: graph.stages.filter((s) => s.key !== key).map((s) => (s.sendBackTo?.includes(key) ? { ...s, sendBackTo: s.sendBackTo.filter((k) => k !== key) } : s)), transitions: unique([...rest, ...joined.filter((t) => t.condition || t.otherwise || !others(t))]) };
}

function reaches(list: Transition[], from: string, to: string): boolean {
  const seen = new Set<string>(), queue = [from];
  while (queue.length) { const at = queue.pop()!; if (at === to) return true; if (seen.has(at)) continue; seen.add(at); queue.push(...list.filter((t) => t.from === at).map((t) => t.to)); }
  return false;
}

/** Swap with the neighbour. Only a straight line has an order to change. */
export function moveStage(graph: WorkflowGraph, key: string, by: -1 | 1): WorkflowGraph {
  const line = asLinear(graph);
  const at = line?.findIndex((s) => s.key === key) ?? -1;
  if (!line || at < 0 || !line[at + by]) return graph;
  const next = [...line];
  [next[at], next[at + by]] = [next[at + by]!, next[at]!];
  return linearGraph(next);
}

export const updateStage = (graph: WorkflowGraph, key: string, change: Partial<Stage>): WorkflowGraph => ({ ...graph, stages: graph.stages.map((s) => (s.key === key ? { ...s, ...change, key } : s)) });
export const connect = (graph: WorkflowGraph, from: string, to: string): WorkflowGraph => ({ ...graph, transitions: unique([...graph.transitions, link(from, to)]) });
export const disconnect = (graph: WorkflowGraph, edge: { from: string; to: string }): WorkflowGraph => ({ ...graph, transitions: graph.transitions.filter((t) => edgeId(t) !== edgeId(edge)) });
export const updateLink = (graph: WorkflowGraph, edge: { from: string; to: string }, change: Partial<Transition>): WorkflowGraph => ({ ...graph, transitions: graph.transitions.map((t) => (edgeId(t) === edgeId(edge) ? { ...t, ...change, from: t.from, to: t.to } : t)) });

export type StageSpot = { key: string; row: number; column: number; columns: number };
/** Rows by longest path from the start, so joins sit below every branch. */
export function arrange(graph: WorkflowGraph): { spots: Map<string, StageSpot>; rows: number } {
  const row = new Map<string, number>([[START, 0]]);
  for (let pass = 0; pass <= graph.stages.length + 1; pass += 1) {
    let moved = false;
    for (const t of graph.transitions) {
      const next = (row.get(t.from) ?? -1) + 1;
      if (row.has(t.from) && next > (row.get(t.to) ?? -1) && next <= graph.stages.length + 1) { row.set(t.to, next); moved = true; }
    }
    if (!moved) break;
  }
  const used = Math.max(0, ...graph.stages.map((s) => row.get(s.key) ?? 0));
  let loose = used;
  for (const s of graph.stages) if (!row.has(s.key)) row.set(s.key, (loose += 1));
  row.set(END, loose + 1);
  const spots = new Map<string, StageSpot>();
  for (let r = 0; r <= loose + 1; r += 1) {
    const here = [START, ...graph.stages.map((s) => s.key), END].filter((k) => row.get(k) === r);
    here.forEach((key, column) => spots.set(key, { key, row: r, column, columns: here.length }));
  }
  return { spots, rows: loose + 2 };
}

const named = (name: string, action: StageAction, selector: StageSelector, over: Partial<Stage> = {}) => ({ name, action, selector, ...over });
const line = (parts: ReturnType<typeof named>[]): WorkflowGraph => {
  const empty: WorkflowGraph = { version: 1, stages: [], transitions: [] };
  return linearGraph(parts.map((p, i) => ({ ...newStage(empty), ...p, key: `stage${i + 1}` })));
};
const officer: StageSelector = { kind: "RELATIONSHIP", contextCode: null, level: 1 };
const next: StageSelector = { kind: "RELATIONSHIP", contextCode: null, level: 2 };
const hr: StageSelector = { kind: "CAPABILITY", capabilityCode: "leave.manage" };

/**
 * The appraisal as it has always run: both rate, the supervisor sets the final
 * ratings, the employee answers, a disagreement gets a second look, both sign,
 * HR reviews and the last officer approves.
 */
export function appraisalGraph(last: { hr: StageSelector; hrName?: string; final: StageSelector; finalName?: string } = { hr: { kind: "CAPABILITY", capabilityCode: "people.manage" }, final: next }): WorkflowGraph {
  const empty: WorkflowGraph = { version: 1, stages: [], transitions: [] };
  const make = (key: string, name: string, action: StageAction, selector: StageSelector, over: Partial<Stage> = {}): Stage => ({ ...newStage(empty), key, name, action, selector, ...over });
  // It is the supervisor's own job, so it waits while they are away.
  const theirs: Partial<Stage> = { waitForOfficer: true, fallback: ["PRIMARY"] };
  const self: StageSelector = { kind: "SUBJECT" };
  return {
    version: 1,
    stages: [
      make("self", "Self-assessment", "SELF_ASSESS", self), make("evaluate", "Supervisor evaluation", "EVALUATE", officer, theirs),
      make("finals", "Final ratings", "MODERATE", officer, theirs), make("respond", "Employee response", "RESPOND", self),
      make("answer", "Second look after a disagreement", "MODERATE", officer, { ...theirs, condition: { match: "ALL", tests: [{ field: "disagreed", op: "eq", value: true }] } }),
      make("employee", "Employee acknowledgement", "ACKNOWLEDGE", self), make("supervisor", "Supervisor signature", "ACKNOWLEDGE", officer, theirs),
      make("review", last.hrName ?? "HR review", "REVIEW", last.hr, { independent: true, sendBackTo: ["finals"] }),
      make("final", last.finalName ?? "Final approval", "APPROVE", last.final, { sendBackTo: ["finals"] }),
    ],
    transitions: [link(START, "self"), link(START, "evaluate"), link("self", "finals"), link("evaluate", "finals"), link("finals", "respond"), link("respond", "answer"), link("answer", "employee"), link("answer", "supervisor"), link("employee", "review"), link("supervisor", "review"), link("review", "final"), link("final", END)],
  };
}

/** Starting points for a new workflow. */
export const STARTERS: { id: string; name: string; about: string; /** Offered for one category only. */ only?: "leave" | "appraisal"; graph: () => WorkflowGraph }[] = [
  { id: "one", name: "One approval", about: "The officer approves.", graph: () => line([named("Officer approval", "APPROVE", officer)]) },
  { id: "two", name: "Two approvals", about: "The officer, then the next officer up.", graph: () => line([named("Officer approval", "APPROVE", officer), named("Next level approval", "APPROVE", next)]) },
  { id: "three", name: "Recommend, approve, record", about: "The officer recommends, the next one approves, HR records it.", graph: () => line([named("Recommendation", "RECOMMEND", officer), named("Approval", "APPROVE", next), named("HR record", "ACKNOWLEDGE", hr)]) },
  { id: "sick", only: "leave", name: "Absence notice", about: "The officer acknowledges, then HR processes it. Nobody approves.", graph: () => line([named("Officer acknowledgement", "ACKNOWLEDGE", officer), named("HR processing", "PROCESS", hr)]) },
  { id: "appraisal", only: "appraisal", name: "Full appraisal", about: "Self-assessment, evaluation, moderation, the employee's response, approval, then the employee acknowledges it.", graph: () => line([
    named("Self-assessment", "SELF_ASSESS", { kind: "SUBJECT" }), named("Supervisor evaluation", "EVALUATE", officer), named("Moderation", "MODERATE", next, { privateNotes: true }),
    named("Employee response", "RESPOND", { kind: "SUBJECT" }), named("Final approval", "APPROVE", next), named("Employee acknowledgement", "ACKNOWLEDGE", { kind: "SUBJECT" }),
  ]) },
  { id: "appraisal_both", only: "appraisal", name: "Both rate, then agree", about: "The employee and the supervisor rate separately. A disagreement gets a second look. Both sign, HR reviews and the next officer approves.", graph: () => appraisalGraph() },
  { id: "notice", name: "Notice only", about: "The department head is told. Nobody signs.", graph: () => line([named("Tell the department head", "NOTIFY", { kind: "DEPARTMENT_HEAD" }, { alsoTell: [{ kind: "DEPARTMENT_HEAD" }] })]) },
];
