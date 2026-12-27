/** Puts a worked-out route into words. Pure and client-safe. */
import { CONDITION_FIELDS, type ConditionField } from "./contexts";
import { conditionPasses, factKey, testsIn, testsOf } from "./graph";
import { END, START, type Condition, type ConditionOperator, type ConditionTest, type Facts, type WorkflowGraph } from "./model";
import type { Simulation } from "./plan";

export const OPERATOR_TEXT: Record<ConditionOperator, string> = { eq: "is", ne: "is not", gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most", between: "is between", in: "is one of", notIn: "is not one of" };

/** `text`: what is asked. `here`: this request's own values. */
export type CheckedCondition = { about: string; text: string; here: string; met: boolean };

type Fields = readonly ConditionField[];
export const periodText = (months: number | undefined) => (months ? `in the last ${months} month${months === 1 ? "" : "s"}` : "this leave year");
/** The name of a fact as it is stored: `takenDays:12` looks back twelve months. */
export function factLabel(key: string, fields: Fields = CONDITION_FIELDS): string {
  const [code, months] = key.split(":");
  const field = fields.find((f) => f.field === code);
  return field ? `${field.label}${field.period ? `, ${periodText(months ? Number(months) : undefined)}` : ""}` : key;
}
function valueText(field: string, value: ConditionTest["value"] | undefined, fields: Fields): string {
  if (Array.isArray(value)) return value.map((v) => valueText(field, v, fields)).join(", ");
  if (value === null || value === undefined) return "not known";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return fields.find((f) => f.field === field)?.options?.find((o) => o.value === value)?.label ?? String(value);
}

export function conditionText(condition: Condition, fields: Fields = CONDITION_FIELDS): string {
  const value = (t: ConditionTest) => (t.op === "between" && Array.isArray(t.value) ? t.value.map((v) => valueText(t.field, v, fields)).join(" and ") : valueText(t.field, t.value, fields));
  const groups = (condition.groups ?? []).filter((g) => testsIn(g).length);
  const parts = [...condition.tests.map((t) => `${factLabel(factKey(t), fields)} ${OPERATOR_TEXT[t.op]} ${value(t)}`), ...groups.map((g) => (testsIn(g).length > 1 ? `(${conditionText(g, fields)})` : conditionText(g, fields)))];
  return parts.join(condition.match === "ALL" ? " and " : " or ");
}

/** The stage conditions and branches this request met on its way, in stage order. */
export function checkedConditions(graph: WorkflowGraph, s: Pick<Simulation, "stages">, facts: Facts, fields: Fields = CONDITION_FIELDS): CheckedCondition[] {
  const reached = new Set([START, ...s.stages.map((p) => p.stage.key)]);
  const name = (key: string) => (key === START ? "the start" : key === END ? "the end" : graph.stages.find((x) => x.key === key)?.name ?? key);
  const row = (about: string, c: Condition): CheckedCondition => ({ about, text: conditionText(c, fields), here: [...new Set(testsIn(c).map(factKey))].map((k) => `${factLabel(k, fields)}: ${valueText(k.split(":")[0]!, facts[k], fields)}`).join(", "), met: conditionPasses(c, facts) });
  const has = (c: Condition | null): c is Condition => testsIn(c).length > 0;
  // A stage is asked about only once something leads to it.
  const asked = new Set(graph.transitions.filter((t) => reached.has(t.from) && conditionPasses(t.condition, facts)).map((t) => t.to));
  return [
    ...graph.transitions.filter((t) => reached.has(t.from) && has(t.condition)).map((t) => row(`From ${name(t.from)} to ${name(t.to)}`, t.condition!)),
    ...graph.stages.filter((x) => has(x.condition) && (reached.has(x.key) || asked.has(x.key))).map((x) => row(x.name, x.condition!)),
  ];
}

/** Facts any of these workflows ask about, as they are stored. */
export function fieldsUsed(graphs: Iterable<WorkflowGraph>): string[] {
  return [...new Set([...graphs].flatMap((g) => testsOf(g).map(factKey)))];
}
