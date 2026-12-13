/** Who a template task is for. Plain lists, never code. Client-safe. */
export const CONDITION_LISTS = ["employmentTypes", "departmentIds", "positionIds", "locationIds"] as const;
export type ConditionList = (typeof CONDITION_LISTS)[number];
export type TaskCondition = Record<ConditionList, string[]>;
/** Null = not known. */
export type ConditionPerson = { employmentType: string | null; departmentId: string | null; positionId: string | null; locationId: string | null };

const VALUE: Record<ConditionList, keyof ConditionPerson> = { employmentTypes: "employmentType", departmentIds: "departmentId", positionIds: "positionId", locationIds: "locationId" };
export const noCondition = (): TaskCondition => ({ employmentTypes: [], departmentIds: [], positionIds: [], locationIds: [] });

/** Null when it is for everyone. */
export function parseCondition(raw: unknown): TaskCondition | null {
  if (!raw || typeof raw !== "object") return null;
  const out = noCondition();
  for (const list of CONDITION_LISTS) {
    const values = (raw as Record<string, unknown>)[list];
    if (Array.isArray(values)) out[list] = [...new Set(values.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 60))].slice(0, 50);
  }
  return CONDITION_LISTS.some((list) => out[list].length) ? out : null;
}

/** Every list that is filled in has to match. Something not known never drops a task. */
export function isFor(raw: unknown, person: ConditionPerson): boolean {
  const condition = parseCondition(raw);
  return !condition || CONDITION_LISTS.every((list) => {
    const value = person[VALUE[list]];
    return !condition[list].length || value == null || condition[list].includes(value);
  });
}

type Conditional = { taskKey?: string | null; code: string | null; dependsOn?: string[]; onlyWhen?: unknown };

/** The tasks this person gets. A task no longer waits for one that was left out. */
export function tasksFor<T extends Conditional>(tasks: T[], person: ConditionPerson): T[] {
  const kept = tasks.filter((t) => isFor(t.onlyWhen, person));
  const keys = new Set(kept.map((t) => t.taskKey ?? t.code));
  return kept.map((t) => (t.dependsOn?.some((key) => !keys.has(key)) ? { ...t, dependsOn: t.dependsOn.filter((key) => keys.has(key)) } : t));
}

/** Tasks that can be done at the same time share a step. Assumes no circle. */
export function taskSteps<T extends { taskKey: string; dependsOn: string[] }>(tasks: T[]): T[][] {
  const byKey = new Map(tasks.map((t) => [t.taskKey, t]));
  const step = new Map<string, number>();
  const of = (key: string, path: string[]): number => {
    if (step.has(key)) return step.get(key)!;
    if (path.includes(key)) return 0;
    const before = byKey.get(key)!.dependsOn.filter((k) => byKey.has(k));
    const value = before.length ? 1 + Math.max(...before.map((k) => of(k, [...path, key]))) : 0;
    step.set(key, value);
    return value;
  };
  const out: T[][] = [];
  for (const t of tasks) (out[of(t.taskKey, [])] ??= []).push(t);
  return Array.from(out, (tasksInStep) => tasksInStep ?? []);
}
