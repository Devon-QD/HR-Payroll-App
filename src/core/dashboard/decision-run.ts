/**
 * Going through the decisions on Home one after another in the side panel:
 * which one is open, which comes next, and what was done on the way. Pure.
 */

export type DecisionNote = { name: string; word: string };

export type DecisionRun<T extends { id: string }> = {
  /** Fixed when the panel opens, so "3 of 6" never changes under anyone. */
  items: T[];
  index: number;
  made: string[];
  later: string[];
  /** The one just dealt with, said at the top of the next. */
  note: DecisionNote | null;
};

/** Opens on `id`; the others follow in the order they were waiting. */
export function startRun<T extends { id: string }>(items: readonly T[], id: string): DecisionRun<T> | null {
  const first = items.find((item) => item.id === id);
  if (!first) return null;
  return { items: [first, ...items.filter((item) => item !== first)], index: 0, made: [], later: [], note: null };
}

/** The item open now; null once the run is finished. */
export function runItem<T extends { id: string }>(run: DecisionRun<T>): T | null {
  return run.items[run.index] ?? null;
}

/**
 * Moves on after a decision or "Later". An item that someone else dealt with
 * meanwhile (no longer in `openIds`) is passed over.
 */
export function advanceRun<T extends { id: string }>(
  run: DecisionRun<T>,
  outcome: "made" | "later",
  note: DecisionNote,
  openIds: readonly string[],
): DecisionRun<T> {
  const current = runItem(run);
  if (!current) return run;
  const open = new Set(openIds);
  let index = run.index + 1;
  while (index < run.items.length && !open.has(run.items[index]!.id)) index += 1;
  return { ...run, index, note, [outcome]: [...run[outcome], current.id] };
}

/** Only these are an answer someone was waiting for. Probation, contracts and leaving stay plain. */
const ANSWERS = new Set(["leave", "changes"]);

/** "3 people have their answer.", once each; null when nobody was waiting. */
export function peopleAnswered(run: DecisionRun<{ id: string; category: string; employeeId?: string }>): string | null {
  const made = new Set(run.made);
  const people = new Set(run.items.flatMap((item) => (made.has(item.id) && ANSWERS.has(item.category) && item.employeeId ? [item.employeeId] : [])));
  return people.size === 0 ? null : `${people.size} ${people.size === 1 ? "person has" : "people have"} their answer.`;
}

/** What "Later" does on Home. */
export const PUT_OFF = "put off until tomorrow";

/** "6 decisions made", "1 decision made and 2 put off", "2 put off". */
export function runSummary(run: Pick<DecisionRun<{ id: string }>, "made" | "later">, laterWord: string = PUT_OFF): string {
  const made = run.made.length > 0 ? `${run.made.length} ${run.made.length === 1 ? "decision" : "decisions"} made` : null;
  const later = run.later.length > 0 ? `${run.later.length} ${laterWord}` : null;
  return [made, later].filter(Boolean).join(", ") || "Nothing decided";
}
