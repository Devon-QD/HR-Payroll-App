/** Puts a worked-out route into words. Pure and client-safe. */
import { CONDITION_FIELDS } from "./contexts";
import { conditionPasses } from "./graph";
import { END, START, type Condition, type ConditionOperator, type ConditionTest, type Facts, type WorkflowGraph } from "./model";
import type { Simulation } from "./plan";

export const OPERATOR_TEXT: Record<ConditionOperator, string> = { eq: "is", ne: "is not", gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most", in: "is one of" };

/** `text`: what is asked. `here`: this request's own values. */
export type CheckedCondition = { about: string; text: string; here: string; met: boolean };

const fieldOf = (code: string) => CONDITION_FIELDS.find((f) => f.field === code);
const labelOf = (code: string) => fieldOf(code)?.label ?? code;
function valueText(field: string, value: ConditionTest["value"] | undefined): string {
  if (Array.isArray(value)) return value.map((v) => valueText(field, v)).join(", ");
  if (value === null || value === undefined) return "not known";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return fieldOf(field)?.options?.find((o) => o.value === value)?.label ?? String(value);
}

export function conditionText(condition: Condition): string {
  return condition.tests.map((t) => `${labelOf(t.field)} ${OPERATOR_TEXT[t.op]} ${valueText(t.field, t.value)}`).join(condition.match === "ALL" ? " and " : " or ");
}

/** The stage conditions and branches this request met on its way, in stage order. */
export function checkedConditions(graph: WorkflowGraph, s: Pick<Simulation, "stages">, facts: Facts): CheckedCondition[] {
  const reached = new Set([START, ...s.stages.map((p) => p.stage.key)]);
  const name = (key: string) => (key === START ? "the start" : key === END ? "the end" : graph.stages.find((x) => x.key === key)?.name ?? key);
  const row = (about: string, c: Condition): CheckedCondition => ({ about, text: conditionText(c), here: [...new Set(c.tests.map((t) => t.field))].map((f) => `${labelOf(f)}: ${valueText(f, facts[f])}`).join(", "), met: conditionPasses(c, facts) });
  const has = (c: Condition | null): c is Condition => Boolean(c?.tests.length);
  // A stage is asked about only once something leads to it.
  const asked = new Set(graph.transitions.filter((t) => reached.has(t.from) && conditionPasses(t.condition, facts)).map((t) => t.to));
  return [
    ...graph.transitions.filter((t) => reached.has(t.from) && has(t.condition)).map((t) => row(`From ${name(t.from)} to ${name(t.to)}`, t.condition!)),
    ...graph.stages.filter((x) => has(x.condition) && (reached.has(x.key) || asked.has(x.key))).map((x) => row(x.name, x.condition!)),
  ];
}

/** Facts any of these workflows ask about. */
export function fieldsUsed(graphs: Iterable<WorkflowGraph>): string[] {
  const out = new Set<string>();
  for (const g of graphs) for (const c of [...g.stages, ...g.transitions]) for (const t of c.condition?.tests ?? []) out.add(t.field);
  return [...out];
}
