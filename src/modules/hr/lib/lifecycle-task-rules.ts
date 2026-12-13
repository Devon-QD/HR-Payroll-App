/** Lifecycle task rules (no Prisma). Client-safe. */
import { isSettled, type RequirementFact } from "@/src/core/lifecycle/requirements";
import { REQUIREMENT_CATALOGUE, type LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { parseCondition, type TaskCondition } from "@/src/modules/hr/lib/lifecycle-task-conditions";

export const OWNER_KINDS = ["EMPLOYEE", "DEPARTMENT", "ROLE"] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number];
export const DUE_ANCHORS = ["OPENED", "START"] as const;
export type DueAnchor = (typeof DUE_ANCHORS)[number];
export type NeededBy = "MILESTONE" | "COMPLETION";

const MILESTONE_CODES: Record<LifecycleKind, string[]> = {
  onboarding: ["ACTIVATE_CONTRACT", "COMPLETE_REQUIRED_DOCS"],
  offboarding: ["CLOSE_CONTRACT", "FREEZE_EMPLOYEE_FILE", "REVOKE_ACCESS", "RETURN_ASSETS"],
};

/** Requirements the built-in steps have always stood for. */
export const CODE_REQUIREMENTS: Record<string, string[]> = {
  ACTIVATE_CONTRACT: ["employment:contract"],
  COMPLETE_REQUIRED_DOCS: ["documents:required"],
  PAYROLL_READINESS: ["payroll:salary", "payroll:setup"],
  RETURN_ASSETS: ["assets:return"],
  REVOKE_ACCESS: ["access:closed"],
};

export type TaskState = {
  code: string | null;
  status: string;
  taskKey?: string | null;
  mandatory?: boolean;
  neededBy?: string | null;
  deferredAt?: Date | null;
};

const done = (task: { status: string }) => task.status === "COMPLETED" || task.status === "SKIPPED";

export const taskKeyOf = (task: { taskKey?: string | null; code: string | null }): string | null => task.taskKey ?? task.code;

export function isMilestone(kind: LifecycleKind, task: Pick<TaskState, "code" | "neededBy">): boolean {
  return task.neededBy ? task.neededBy === "MILESTONE" : task.code != null && MILESTONE_CODES[kind].includes(task.code);
}

/**
 * Where a case stands. Optional tasks never hold it up. A task put off for
 * later does not stop somebody starting work, but never clears a leaver, and
 * the case stays open until it is really done.
 */
export function caseStage(kind: LifecycleKind, tasks: TaskState[]): "OPEN" | "MILESTONE" | "COMPLETED" {
  const needed = tasks.some((t) => t.mandatory !== false) ? tasks.filter((t) => t.mandatory !== false) : tasks;
  if (needed.length > 0 && needed.every(done)) return "COMPLETED";
  const milestone = needed.filter((t) => isMilestone(kind, t));
  const passed = (t: TaskState) => done(t) || (kind === "onboarding" && t.deferredAt != null);
  return milestone.length > 0 && milestone.every(passed) ? "MILESTONE" : "OPEN";
}

/** Labels of unfinished tasks this one waits for. */
export function waitingFor<T extends TaskState & { label: string }>(task: { dependsOn: string[] }, tasks: T[]): string[] {
  return tasks.filter((t) => !done(t) && task.dependsOn.includes(taskKeyOf(t) ?? "")).map((t) => t.label);
}

/**
 * SETTLED: every requirement is met. UNSETTLED: a module says one is not.
 * UNKNOWN: a module could not answer, or has nothing to say about this person;
 * that neither completes nor reopens anything.
 */
export function requirementState(keys: string[], facts: RequirementFact[]): { state: "SETTLED" | "UNSETTLED" | "UNKNOWN"; reasons: string[]; failed: boolean } {
  const found = keys.map((key) => facts.find((f) => f.key === key));
  const failed = facts.some((f) => f.state === "UNKNOWN" && keys.some((key) => key.startsWith(`${f.area.toLowerCase()}:`)));
  const open = found.filter((f): f is RequirementFact => f != null && f.state !== "UNKNOWN" && !isSettled(f));
  if (open.length) return { state: "UNSETTLED", reasons: open.map((f) => f.reason ?? f.label), failed };
  if (keys.length === 0 || found.some((f) => f == null || f.state === "UNKNOWN")) return { state: "UNKNOWN", reasons: [], failed };
  return { state: "SETTLED", reasons: [], failed };
}

export type OwnedTaskState = "TODO" | "WAITING" | "DONE" | "CHECK" | "BLOCKED" | "PUT_OFF" | "HR_BLOCKED" | "EARLIER_STEP";

/**
 * How a task stands for one person. TODO, CHECK and HR_BLOCKED ask them to do
 * something; the rest are waiting on somebody else, or on a date.
 */
export function ownedTaskState(
  task: { status: string; submittedAt: Date | null; submittedByUserId: string | null; deferredUntil: Date | null },
  viewer: { today: string; yours: boolean; userId: string; isHr: boolean; runsCase: boolean; waiting: boolean },
): OwnedTaskState {
  if (done(task)) return "DONE";
  if (task.submittedAt) return viewer.isHr && task.submittedByUserId !== viewer.userId ? "CHECK" : "WAITING";
  if (task.status === "BLOCKED") return viewer.isHr && viewer.runsCase ? "HR_BLOCKED" : "BLOCKED";
  if (task.deferredUntil && task.deferredUntil.toISOString().slice(0, 10) > viewer.today) return "PUT_OFF";
  return viewer.waiting ? "EARLIER_STEP" : "TODO";
}

export const asksSomething = (state: OwnedTaskState) => state === "TODO" || state === "CHECK" || state === "HR_BLOCKED";

/** End of the due day. START is the first day of work, or the last one. */
export function anchoredDueAt(task: { dueAnchor: string | null; dueOffsetDays: number | null }, dates: { openedAt: Date; start: Date | null }): Date | null {
  if (!task.dueAnchor || task.dueOffsetDays == null) return null;
  const from = task.dueAnchor === "START" ? dates.start : dates.openedAt;
  if (!from) return null;
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + task.dueOffsetDays, 23, 59, 59));
}

export type TemplateTaskInput = {
  taskKey: string;
  code: string | null;
  label: string;
  instructions: string | null;
  mandatory: boolean;
  neededBy: NeededBy;
  ownerKind: OwnerKind | null;
  ownerId: string | null;
  requirementKeys: string[];
  dependsOn: string[];
  needsCheck: boolean;
  waivable: boolean;
  dueAnchor: DueAnchor | null;
  dueOffsetDays: number | null;
  /** Who it is for. Left out or null = everyone. */
  onlyWhen?: TaskCondition | null;
};

/** The first circle of tasks waiting for each other, as labels, or null. */
export function findCircle(tasks: Pick<TemplateTaskInput, "taskKey" | "label" | "dependsOn">[]): string[] | null {
  const byKey = new Map(tasks.map((t) => [t.taskKey, t]));
  const clear = new Set<string>();
  const visit = (key: string, path: string[]): string[] | null => {
    if (path.includes(key)) return [...path.slice(path.indexOf(key)), key].map((k) => byKey.get(k)!.label);
    if (clear.has(key)) return null;
    for (const next of byKey.get(key)!.dependsOn) {
      const circle = byKey.has(next) ? visit(next, [...path, key]) : null;
      if (circle) return circle;
    }
    clear.add(key);
    return null;
  };
  for (const task of tasks) {
    const circle = visit(task.taskKey, []);
    if (circle) return circle;
  }
  return null;
}

export function validateTask(kind: LifecycleKind, task: TemplateTaskInput): string[] {
  const name = task.label.trim() || "A task with no name";
  const out: string[] = [];
  if (task.label.trim().length < 3 || task.label.length > 160) out.push(`${name}: use a name of 3 to 160 characters.`);
  if ((task.instructions?.length ?? 0) > 2000) out.push(`${name}: keep the instructions under 2,000 characters.`);
  if (task.ownerKind && !OWNER_KINDS.includes(task.ownerKind)) out.push(`${name}: choose who does it.`);
  if ((task.ownerKind === "DEPARTMENT" || task.ownerKind === "ROLE") !== (task.ownerId != null)) out.push(`${name}: choose which department or role does it.`);
  if (!["MILESTONE", "COMPLETION"].includes(task.neededBy)) out.push(`${name}: choose when it is needed.`);
  if (task.requirementKeys.some((key) => !REQUIREMENT_CATALOGUE[kind].some((r) => r.key === key))) out.push(`${name}: that requirement can't be used here.`);
  if (task.dueAnchor && (!DUE_ANCHORS.includes(task.dueAnchor) || !Number.isInteger(task.dueOffsetDays) || Math.abs(task.dueOffsetDays!) > 730)) out.push(`${name}: enter a due time within 730 days.`);
  if (task.code === "REVOKE_ACCESS" && parseCondition(task.onlyWhen)) out.push(`${name}: this step is for everyone who leaves.`);
  if (task.code && task.needsCheck) out.push(`${name}: a built-in step already has its own check.`);
  return out;
}

export function validateTemplate(kind: LifecycleKind, name: string, tasks: TemplateTaskInput[]): string[] {
  const out: string[] = [];
  if (name.trim().length < 3 || name.length > 120) out.push("Use a template name of 3 to 120 characters.");
  if (tasks.length === 0) out.push("Add at least one task.");
  if (tasks.length > 80) out.push("Keep a template to 80 tasks.");
  if (tasks.length > 0 && !tasks.some((t) => t.mandatory)) out.push("At least one task must be required, or the case could never finish.");
  else if (tasks.length > 0 && !tasks.some((t) => t.mandatory && !parseCondition(t.onlyWhen))) out.push("At least one required task must be for everyone, or some people would get an empty case.");
  if (new Set(tasks.map((t) => t.taskKey)).size !== tasks.length) out.push("Two tasks are the same.");
  out.push(...tasks.flatMap((t) => validateTask(kind, t)));
  for (const task of tasks) {
    for (const key of task.dependsOn) {
      const other = tasks.find((t) => t.taskKey === key);
      if (!other) out.push(`${task.label}: it waits for a task that is no longer here.`);
      else if (task.mandatory && !other.mandatory) out.push(`${task.label}: a required task can't wait for an optional one (${other.label}).`);
    }
  }
  const circle = findCircle(tasks);
  if (circle) out.push(`These tasks wait for each other: ${circle.join(" → ")}.`);
  return out;
}
