/**
 * Who did each step of an action that takes more than one person (created,
 * approved, posted…). Client-safe: names are looked up with `userNames`.
 */
export type DidStep = {
  /** Past tense, for example "Approved". */
  action: string;
  /** Null when the person was not recorded. */
  name: string | null;
  at: string | null;
};

type StepInput = {
  action: string;
  userId: string | null | undefined;
  at?: Date | string | null;
};

/** Steps that have happened, in order. A step with no person and no date has not. */
export function didSteps(names: ReadonlyMap<string, string>, steps: readonly StepInput[]): DidStep[] {
  return steps
    .filter((step) => Boolean(step.userId || step.at))
    .map((step) => ({
      action: step.action,
      name: step.userId ? (names.get(step.userId) ?? "a former user") : null,
      at: step.at instanceof Date ? step.at.toISOString() : (step.at ?? null),
    }));
}

/** The person who decided is stored in one column for both outcomes. */
export function decidedAction(status: string): "Approved" | "Rejected" {
  return status === "REJECTED" ? "Rejected" : "Approved";
}
