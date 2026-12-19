/**
 * What can happen to one task on an onboarding or exit case. Both kinds of
 * case use the same rules; only the tables differ. Every change is one
 * transaction under the case lock, is audited, and then works out the case
 * again.
 */
import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { loadEmployeeReadiness } from "@/src/core/lifecycle/get-employee-readiness";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { isOutstanding } from "@/src/modules/assets/lib/exit-assets";
import { syncExitAssets } from "@/src/modules/assets/services/exit-assets";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  anchoredDueAt,
  caseStage,
  requirementState,
  validateTask,
  waitingFor,
  type TemplateTaskInput,
} from "@/src/modules/hr/lib/lifecycle-task-rules";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { findLogin, loginProblem } from "@/src/modules/hr/services/exit-login";

type Tx = Prisma.TransactionClient;
/** `employeeId` is the person signed in, so nobody settles their own case. */
export type LifecycleActor = { userId: string; employeeId: string | null; organizationId: string; audit?: Partial<AuditRequestMetadata> };
export type TaskResult = { ok: true; message: string } | { ok: false; message: string };
const refuse = (message: string): TaskResult => ({ ok: false, message });

export const OPEN_TASK_STATUSES = ["PENDING", "IN_PROGRESS", "BLOCKED"] as const;
const isOpen = (status: string) => (OPEN_TASK_STATUSES as readonly string[]).includes(status);
const CLOSED_MESSAGE = "This task is already settled, or its case is closed. Refresh the page to see where it stands.";
const OWN_CASE = "This is your own case, so someone else has to do this.";

/** The two task tables have the same columns, so one set of calls serves both. */
const taskTable = (tx: Tx, kind: LifecycleKind) =>
  (kind === "onboarding" ? tx.employeeOnboardingTask : tx.employeeOffboardingTask) as unknown as Tx["employeeOnboardingTask"];

type CaseRow = { id: string; organizationId: string; employeeId: string; status: string; openedAt: Date; start: Date | null; milestoneAt: Date | null };

async function readCase(tx: Tx, kind: LifecycleKind, id: string): Promise<CaseRow | null> {
  const common = { id: true, organizationId: true, employeeId: true, status: true, openedAt: true } as const;
  if (kind === "onboarding") {
    const row = await tx.employeeOnboardingCase.findUnique({ where: { id }, select: { ...common, confirmedStartDate: true, proposedStartDate: true, readyAt: true } });
    return row && { ...row, start: row.confirmedStartDate ?? row.proposedStartDate, milestoneAt: row.readyAt };
  }
  const row = await tx.employeeOffboardingCase.findUnique({ where: { id }, select: { ...common, lastWorkingDate: true, clearedAt: true } });
  return row && { ...row, start: row.lastWorkingDate, milestoneAt: row.clearedAt };
}

const caseIsOpen = (status: string) => ["OPEN", "READY", "CLEARED"].includes(status);

/** Finishing, changing and cancelling one case wait for each other. */
export async function lockCase(tx: Tx, caseId: string): Promise<void> {
  await lockAdvisoryXact(tx, "lifecycle-case-tasks", caseId);
}

/**
 * Work out an open case from its tasks. It can go back as well as forward: a
 * reopened task takes "ready" or "cleared" away again. A closed case stays.
 */
export async function recomputeCase(tx: Tx, kind: LifecycleKind, caseId: string): Promise<string> {
  const row = await readCase(tx, kind, caseId);
  if (!row || !caseIsOpen(row.status)) return row?.status ?? "CANCELLED";
  if (kind === "offboarding") await holdForEquipment(tx, row);
  const tasks = await taskTable(tx, kind).findMany({ where: { caseId }, select: { code: true, status: true, mandatory: true, neededBy: true, deferredAt: true } });
  const stage = caseStage(kind, tasks);
  const now = new Date();
  const milestoneAt = stage === "OPEN" ? null : (row.milestoneAt ?? now);
  const completedAt = stage === "COMPLETED" ? now : null;
  if (kind === "onboarding") {
    const status = stage === "MILESTONE" ? "READY" : stage;
    await tx.employeeOnboardingCase.update({ where: { id: caseId }, data: { status, readyAt: milestoneAt, completedAt } });
    return status;
  }
  const status = stage === "MILESTONE" ? "CLEARED" : stage;
  await tx.employeeOffboardingCase.update({ where: { id: caseId }, data: { status, clearedAt: milestoneAt, completedAt } });
  return status;
}

const returnsEquipment = (task: { code: string | null; requirementKeys: string[] }) => task.code === "RETURN_ASSETS" || task.requirementKeys.includes("assets:return");

/**
 * The final check on equipment, read from the register under the lock that
 * giving somebody equipment also takes. While anything is outstanding, a
 * return task that was done is needed again. One that was waived stays waived
 * unless something was given to them since. If the template has no such task,
 * one is added. Returns whether a task changed.
 */
async function holdForEquipment(tx: Tx, row: CaseRow): Promise<boolean> {
  const open = (await syncExitAssets(tx, row)).filter((item) => isOutstanding(item.state));
  if (open.length === 0) return false;
  const table = taskTable(tx, "offboarding");
  const all = await table.findMany({ where: { caseId: row.id } });
  const tied = all.filter(returnsEquipment);
  const list = open.map((item) => item.assetNumber).join(", ");
  if (tied.length === 0) {
    const created = await table.create({
      data: {
        caseId: row.id, code: "RETURN_ASSETS", taskKey: "RETURN_ASSETS", label: "Return or settle their equipment", mandatory: true, neededBy: "MILESTONE",
        requirementKeys: ["assets:return"], sortOrder: Math.max(0, ...all.map((t) => t.sortOrder)) + 10,
      },
    });
    await auditTask(tx, "offboarding", { actor: null, organizationId: row.organizationId, taskId: created.id, action: "CREATE", description: `They hold equipment, so it has to be returned or settled: ${list}.` });
    return true;
  }
  let changed = false;
  for (const task of tied) {
    const settledAt = task.waivedAt ?? (task.status === "SKIPPED" ? task.completedAt : null);
    if (isOpen(task.status) || (settledAt && !open.some((item) => item.heldSince > settledAt))) continue;
    await table.update({ where: { id: task.id }, data: { ...CLEARED_TASK } });
    await auditTask(tx, "offboarding", { actor: null, organizationId: row.organizationId, taskId: task.id, action: "REOPEN", description: `"${task.label}" is needed again: ${list}.` });
    changed = true;
  }
  return changed;
}

export async function auditTask(
  tx: Tx,
  kind: LifecycleKind,
  input: { actor: LifecycleActor | null; organizationId: string; taskId: string; action: string; description: string; before?: Prisma.InputJsonObject; after?: Prisma.InputJsonObject },
): Promise<void> {
  await recordAuditEvent(tx, {
    userId: input.actor?.userId ?? null,
    organizationId: input.organizationId,
    moduleKey: "hr",
    action: input.action,
    entityType: kind === "onboarding" ? "EmployeeOnboardingTask" : "EmployeeOffboardingTask",
    entityId: input.taskId,
    description: input.description,
    oldValues: input.before ?? null,
    newValues: input.after ?? null,
    ...input.actor?.audit,
  });
}

type TaskRow = Prisma.EmployeeOnboardingTaskGetPayload<object>;

/** Run one change on a task of an open case in the actor's organisation. */
async function changeTask(
  kind: LifecycleKind,
  actor: LifecycleActor,
  taskId: string,
  work: (tx: Tx, task: TaskRow, row: CaseRow) => Promise<{ data: Prisma.EmployeeOnboardingTaskUncheckedUpdateInput; action: string; description: string; message: string } | string>,
): Promise<TaskResult> {
  return prisma.$transaction(async (tx) => {
    const table = taskTable(tx, kind);
    const found = await table.findFirst({ where: { id: taskId, case: { organizationId: actor.organizationId } }, select: { caseId: true } });
    if (!found) return refuse("We couldn't find this task. It may have been deleted — refresh the page.");
    await lockCase(tx, found.caseId);
    const [task, row] = [await table.findUniqueOrThrow({ where: { id: taskId } }), await readCase(tx, kind, found.caseId)];
    if (!row || !caseIsOpen(row.status)) return refuse(CLOSED_MESSAGE);
    const change = await work(tx, task, row);
    if (typeof change === "string") return refuse(change);
    await table.update({ where: { id: taskId }, data: change.data });
    const caseStatus = await recomputeCase(tx, kind, row.id);
    const changed = Object.keys(change.data) as (keyof TaskRow)[];
    const plain = (v: object) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
    await auditTask(tx, kind, {
      actor, organizationId: row.organizationId, taskId, action: change.action, description: change.description,
      before: plain(Object.fromEntries(changed.map((key) => [key, task[key]]))),
      after: plain({ ...change.data, caseStatus }),
    });
    return { ok: true, message: change.message };
  });
}

const endOfDay = (day: string) => new Date(`${day}T23:59:59.000Z`);
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;

export function deferTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; until: string; reason: string; today: string }): Promise<TaskResult> {
  return changeTask(kind, actor, input.taskId, async (_tx, task) => {
    if (!isOpen(task.status)) return CLOSED_MESSAGE;
    if (!isDay(input.until) || input.until <= input.today) return "Choose a day after today to come back to it.";
    if (input.reason.length < 5) return "Say why it has to wait.";
    return {
      data: {
        deferredAt: new Date(), deferredByUserId: actor.userId, deferredUntil: new Date(`${input.until}T00:00:00.000Z`), deferredReason: input.reason,
        // The reminder follows the new date, and a later change of start date leaves it alone.
        dueAt: endOfDay(input.until), dueAnchor: null, dueOffsetDays: null,
      },
      action: "DEFER", description: `Put off "${task.label}" until ${input.until}: ${input.reason}`, message: "Put off. It stays on the list until it is done.",
    };
  });
}

/** Whoever has the task cannot do it. It stays with them until HR opens it again. */
export function reportTaskBlocked(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; reason: string }): Promise<TaskResult> {
  return changeTask(kind, actor, input.taskId, async (_tx, task) => {
    if (!isOpen(task.status) || task.submittedAt) return CLOSED_MESSAGE;
    if (task.status === "BLOCKED") return "HR has already been told.";
    if (input.reason.length < 5) return "Say what is in the way.";
    return { data: { status: "BLOCKED", notes: input.reason }, action: "BLOCK", description: `Could not do "${task.label}": ${input.reason}`, message: "HR has been told." };
  });
}

/** A task put off, or blocked, is needed now. */
export function resumeTask(kind: LifecycleKind, actor: LifecycleActor, taskId: string): Promise<TaskResult> {
  return changeTask(kind, actor, taskId, async (_tx, task) =>
    !isOpen(task.status) || (!task.deferredAt && task.status !== "BLOCKED")
      ? CLOSED_MESSAGE
      : {
          data: { deferredAt: null, deferredByUserId: null, deferredUntil: null, deferredReason: null, ...(task.status === "BLOCKED" ? { status: "PENDING" as const } : {}) },
          action: "RESUME", description: `"${task.label}" is needed now.`, message: "It is needed now.",
        },
  );
}

export function waiveTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; reason: string }): Promise<TaskResult> {
  return changeTask(kind, actor, input.taskId, async (tx, task, row) => {
    if (!isOpen(task.status)) return CLOSED_MESSAGE;
    if (row.employeeId === actor.employeeId) return OWN_CASE;
    if (kind === "offboarding" && returnsEquipment(task) && (await syncExitAssets(tx, row)).some((item) => isOutstanding(item.state))) {
      return "They still have equipment to settle. Return each item, or allow an exception for it, under Equipment.";
    }
    // A login left open is a security matter, not a formality.
    if (task.code === "REVOKE_ACCESS") return "Closing their login can't be waived.";
    if (!task.waivable) return "Your organisation has set this task as one that can't be waived.";
    if (input.reason.length < 5) return "Give the reason it is not needed.";
    const now = new Date();
    return {
      data: { status: "SKIPPED", completedAt: now, completedByUserId: actor.userId, waivedAt: now, waivedByUserId: actor.userId, waivedReason: input.reason, settledBySystem: false },
      action: "WAIVE", description: `Waived "${task.label}": ${input.reason}`, message: "Waived. Your reason is kept with the case.",
    };
  });
}

const CLEARED_TASK = { status: "PENDING", completedAt: null, completedByUserId: null, submittedAt: null, submittedByUserId: null, waivedAt: null, waivedByUserId: null, waivedReason: null, settledBySystem: false } as const;

export function reopenTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; reason: string }): Promise<TaskResult> {
  return changeTask(kind, actor, input.taskId, async (_tx, task) => {
    if (isOpen(task.status)) return "This task is already open.";
    // Built-in steps did something real (closed a login, froze a file).
    if (task.code && !task.waivedAt) return "A built-in step that was done can't be reopened. Change it on its own page.";
    if (input.reason.length < 5) return "Say why it is being reopened.";
    return { data: { ...CLEARED_TASK }, action: "REOPEN", description: `Reopened "${task.label}": ${input.reason}`, message: "Reopened." };
  });
}

/** The second person's answer on a task that needs a check. */
export function checkTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; accept: boolean; note: string }): Promise<TaskResult> {
  return changeTask(kind, actor, input.taskId, async (_tx, task, row) => {
    if (!isOpen(task.status) || !task.submittedAt) return CLOSED_MESSAGE;
    if (row.employeeId === actor.employeeId) return OWN_CASE;
    if (task.submittedByUserId === actor.userId) return "You did this one, so someone else has to check it.";
    if (!input.accept) {
      if (input.note.length < 5) return "Say what needs to be put right.";
      return { data: { ...CLEARED_TASK, notes: input.note }, action: "RETURN", description: `Sent back "${task.label}": ${input.note}`, message: "Sent back." };
    }
    return { data: { status: "COMPLETED", completedAt: new Date(), completedByUserId: actor.userId }, action: "VERIFY", description: `Checked "${task.label}".`, message: "Checked and done." };
  });
}

/**
 * Before somebody marks a task done by hand. SUBMITTED means it now waits for
 * a second person; PROCEED means the caller completes it.
 */
export async function beforeManualCompletion(kind: LifecycleKind, actor: LifecycleActor, taskId: string, note: string | null): Promise<{ next: "PROCEED" } | { next: "STOP"; result: TaskResult }> {
  const stop = (result: TaskResult) => ({ next: "STOP" as const, result });
  const task = await taskTable(prisma, kind).findFirst({
    where: { id: taskId, case: { organizationId: actor.organizationId } },
    include: { case: { select: { employeeId: true, tasks: { select: { code: true, taskKey: true, status: true, label: true } } } } },
  });
  if (!task || !isOpen(task.status)) return stop(refuse(CLOSED_MESSAGE));
  if (task.submittedAt) return stop(refuse("This is waiting for someone to check it."));
  const first = waitingFor(task, task.case.tasks);
  // A login is closed when it has to be, not after the rest.
  if (first.length && task.code !== "REVOKE_ACCESS") return stop(refuse(`Do this first: ${first.join(", ")}.`));
  // Built-in steps have their own checks in the action.
  if (!task.code && task.requirementKeys.length) {
    const readiness = await loadEmployeeReadiness(actor.organizationId, task.case.employeeId);
    const { state, reasons, failed } = requirementState(task.requirementKeys, readiness?.facts ?? []);
    if (failed) return stop(refuse("This could not be checked just now. Try again in a moment."));
    if (state === "UNSETTLED") return stop(refuse(`Not yet: ${reasons.join(" ")}`));
  }
  if (!task.needsCheck) return { next: "PROCEED" };
  return stop(
    await changeTask(kind, actor, taskId, async (_tx, current) =>
      !isOpen(current.status) || current.submittedAt
        ? CLOSED_MESSAGE
        : { data: { status: "IN_PROGRESS", submittedAt: new Date(), submittedByUserId: actor.userId, notes: note ?? current.notes }, action: "SUBMIT", description: `Did "${current.label}", waiting for a check.`, message: "Done. Someone else now has to check it." },
    ),
  );
}

/** The owner must be a real department or role of this organisation. */
export async function ownerProblem(tx: Tx, organizationId: string, owners: Pick<TemplateTaskInput, "ownerKind" | "ownerId">[]): Promise<string | null> {
  const ids = (kind: string) => [...new Set(owners.flatMap((o) => (o.ownerKind === kind && o.ownerId ? [o.ownerId] : [])))];
  const [departments, roles] = [ids("DEPARTMENT"), ids("ROLE")];
  const [foundDepartments, foundRoles] = await Promise.all([
    departments.length ? tx.department.count({ where: { id: { in: departments }, organizationId, isActive: true } }) : 0,
    roles.length ? tx.role.count({ where: { id: { in: roles }, organizationId, isActive: true } }) : 0,
  ]);
  return foundDepartments === departments.length && foundRoles === roles.length ? null : "One of the departments or roles is no longer in use. Choose another.";
}

/** Add a task to one person's case, without touching the template. */
export async function addTask(kind: LifecycleKind, actor: LifecycleActor, input: { caseId: string; task: Omit<TemplateTaskInput, "taskKey" | "code" | "dependsOn"> }): Promise<TaskResult> {
  const task: TemplateTaskInput = { ...input.task, label: input.task.label.trim(), taskKey: `own_${randomUUID().slice(0, 12)}`, code: null, dependsOn: [] };
  // It is for the one person whose case this is.
  delete task.onlyWhen;
  const problems = validateTask(kind, task);
  if (problems.length) return refuse(problems.join(" "));
  return prisma.$transaction(async (tx) => {
    await lockCase(tx, input.caseId);
    const row = await readCase(tx, kind, input.caseId);
    if (!row || row.organizationId !== actor.organizationId) return refuse("We couldn't find this case. It may have been deleted — refresh the page.");
    if (!caseIsOpen(row.status)) return refuse("That case is closed.");
    const owner = await ownerProblem(tx, actor.organizationId, [task]);
    if (owner) return refuse(owner);
    const table = taskTable(tx, kind);
    const last = await table.aggregate({ where: { caseId: row.id }, _max: { sortOrder: true } });
    const created = await table.create({
      data: {
        ...task, code: null, caseId: row.id, sortOrder: (last._max.sortOrder ?? 0) + 10,
        dueAt: anchoredDueAt(task, row), assigneeUserId: task.ownerKind ? null : actor.userId,
      },
    });
    const caseStatus = await recomputeCase(tx, kind, row.id);
    await auditTask(tx, kind, { actor, organizationId: row.organizationId, taskId: created.id, action: "CREATE", description: `Added "${task.label}" to this case.`, after: { ...task, caseStatus } });
    return { ok: true, message: "Task added to this case." };
  });
}

/** The first day of work, or the last one, changed. Only open tasks move. */
export async function changeCaseDate(kind: LifecycleKind, actor: LifecycleActor, input: { caseId: string; date: string }): Promise<TaskResult> {
  if (!isDay(input.date)) return refuse("Enter a valid date.");
  const start = new Date(`${input.date}T00:00:00.000Z`);
  return prisma.$transaction(async (tx) => {
    await lockCase(tx, input.caseId);
    const row = await readCase(tx, kind, input.caseId);
    if (!row || row.organizationId !== actor.organizationId) return refuse("We couldn't find this case. It may have been deleted — refresh the page.");
    if (!caseIsOpen(row.status)) return refuse("That case is closed.");
    if (kind === "onboarding") await tx.employeeOnboardingCase.update({ where: { id: row.id }, data: { confirmedStartDate: start } });
    const login = kind === "offboarding" ? await moveAccessEnd(tx, actor, row, start) : "";
    const table = taskTable(tx, kind);
    const open = await table.findMany({ where: { caseId: row.id, status: { in: [...OPEN_TASK_STATUSES] }, dueAnchor: "START" } });
    for (const task of open) await table.update({ where: { id: task.id }, data: { dueAt: anchoredDueAt(task, { ...row, start }) } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: row.organizationId, moduleKey: "hr", action: "UPDATE",
      entityType: kind === "onboarding" ? "EmployeeOnboardingCase" : "EmployeeOffboardingCase", entityId: row.id,
      description: `${kind === "onboarding" ? "Start date" : "Last working day"} set to ${input.date}; ${open.length} due dates moved.`,
      oldValues: { date: row.start?.toISOString().slice(0, 10) ?? null }, newValues: { date: input.date, tasksMoved: open.length }, ...actor.audit,
    });
    return { ok: true, message: `Saved.${open.length ? ` ${open.length} due ${open.length === 1 ? "date" : "dates"} moved with it.` : ""}${login}` };
  });
}

/** The last day moved. The login's closing day follows it if it was set to; a login already closed stays closed. */
async function moveAccessEnd(tx: Tx, actor: LifecycleActor, row: CaseRow, lastWorkingDate: Date): Promise<string> {
  const before = await tx.employeeOffboardingCase.findUniqueOrThrow({ where: { id: row.id }, select: { accessEndsOn: true, accessFollowsLastDay: true, accessClosedAt: true } });
  const follows = before.accessFollowsLastDay && before.accessEndsOn != null && before.accessClosedAt == null;
  const user = follows ? await findLogin(tx, row) : null;
  const allowed = follows && (!user || (await loginProblem(actor.userId, user, tx)) == null);
  await tx.employeeOffboardingCase.update({ where: { id: row.id }, data: { lastWorkingDate, ...(allowed ? { accessEndsOn: lastWorkingDate } : {}) } });
  if (allowed) return " Their login now closes after that day.";
  if (follows) return ` Their login still closes after ${before.accessEndsOn!.toISOString().slice(0, 10)}: you may not change this account, so ask an administrator.`;
  return before.accessClosedAt && row.start && lastWorkingDate > row.start ? " Their login is already closed. Open it again under Access if they need it." : "";
}

/**
 * Bring one open case in line with what the modules report. A met requirement
 * settles its task; on an exit, or where the system settled it, one that is no
 * longer met reopens it. Waived tasks, and tasks with no requirement, are left
 * alone. Safe to run at any time, as often as you like.
 */
export async function reconcileCase(kind: LifecycleKind, caseId: string, known?: { leaving: boolean; facts: RequirementFact[] }): Promise<{ settled: number; reopened: number }> {
  const result = { settled: 0, reopened: 0 };
  const before = await readCase(prisma, kind, caseId);
  if (!before || !caseIsOpen(before.status)) return result;
  if (kind === "offboarding") {
    await prisma.$transaction(async (tx) => {
      await lockCase(tx, caseId);
      const row = await readCase(tx, kind, caseId);
      if (row && caseIsOpen(row.status) && (await holdForEquipment(tx, row))) {
        result.reopened += 1;
        await recomputeCase(tx, kind, caseId);
      }
    });
  }
  if ((await taskTable(prisma, kind).count({ where: { caseId, requirementKeys: { isEmpty: false } } })) === 0) return result;
  const readiness = known ?? (await loadEmployeeReadiness(before.organizationId, before.employeeId));
  // Someone leaving is asked different questions, so joining tasks wait.
  if (!readiness || readiness.leaving !== (kind === "offboarding")) return result;

  return prisma.$transaction(async (tx) => {
    await lockCase(tx, caseId);
    const row = await readCase(tx, kind, caseId);
    if (!row || !caseIsOpen(row.status)) return result;
    const table = taskTable(tx, kind);
    for (const task of await table.findMany({ where: { caseId, requirementKeys: { isEmpty: false } } })) {
      const { state, reasons } = requirementState(task.requirementKeys, readiness.facts);
      const now = new Date();
      if (state === "SETTLED" && isOpen(task.status) && !task.submittedAt) {
        await table.update({
          where: { id: task.id },
          data: task.needsCheck
            ? { status: "IN_PROGRESS", submittedAt: now, submittedByUserId: null, settledBySystem: true }
            : { status: "COMPLETED", completedAt: now, completedByUserId: null, settledBySystem: true },
        });
        await auditTask(tx, kind, { actor: null, organizationId: row.organizationId, taskId: task.id, action: "SETTLE", description: `"${task.label}" was done on its own page.`, after: { requirements: task.requirementKeys } });
        result.settled += 1;
      } else if (state === "UNSETTLED" && (task.status === "COMPLETED" || task.submittedAt) && (task.settledBySystem || (kind === "offboarding" && task.status === "COMPLETED"))) {
        await table.update({ where: { id: task.id }, data: { ...CLEARED_TASK } });
        await auditTask(tx, kind, { actor: null, organizationId: row.organizationId, taskId: task.id, action: "REOPEN", description: `"${task.label}" is needed again: ${reasons.join(" ")}`, after: { requirements: task.requirementKeys } });
        result.reopened += 1;
      }
    }
    if (result.settled + result.reopened > 0) await recomputeCase(tx, kind, caseId);
    return result;
  });
}

/** The scheduled pass, so a case keeps up even when nobody opens it. */
export async function reconcileOpenCases(): Promise<{ cases: number; settled: number; reopened: number; failed: number }> {
  const tied = { tasks: { some: { requirementKeys: { isEmpty: false } } }, employee: staffOnlyEmployeeWhere() };
  const [joining, leaving] = await Promise.all([
    prisma.employeeOnboardingCase.findMany({ where: { status: { in: ["OPEN", "READY"] }, ...tied }, select: { id: true } }),
    // Every exit: equipment counts whether or not a task is tied to it.
    prisma.employeeOffboardingCase.findMany({ where: { status: { in: ["OPEN", "CLEARED"] }, employee: tied.employee }, select: { id: true } }),
  ]);
  const total = { cases: 0, settled: 0, reopened: 0, failed: 0 };
  for (const [kind, id] of [...joining.map((c) => ["onboarding", c.id] as const), ...leaving.map((c) => ["offboarding", c.id] as const)]) {
    total.cases += 1;
    try {
      const { settled, reopened } = await reconcileCase(kind, id);
      total.settled += settled;
      total.reopened += reopened;
    } catch (error) {
      total.failed += 1;
      console.error(`[lifecycle] ${kind} case ${id} could not be brought up to date:`, error);
    }
  }
  return total;
}

/** Why a task that came with the checklist can only be waived, not changed or deleted. */
export const TEMPLATE_TASK_FIXED_REASON = "This task came with the checklist, so it can't be changed or deleted here. Waive it if it is not needed, or change it in the template.";

const auditEntityType = (kind: LifecycleKind) => (kind === "onboarding" ? "EmployeeOnboardingTask" : "EmployeeOffboardingTask");

/**
 * Tasks somebody added by hand to one case (addTask): they have no built-in
 * code and their creation was recorded with the person who added them.
 * Template tasks and tasks the system added have neither.
 */
export async function handAddedTaskIds(client: Tx | typeof prisma, kind: LifecycleKind, taskIds: string[]): Promise<Set<string>> {
  if (taskIds.length === 0) return new Set();
  const rows = await client.auditEvent.findMany({
    where: { entityType: auditEntityType(kind), entityId: { in: taskIds }, action: "CREATE", userId: { not: null } },
    select: { entityId: true },
  });
  return new Set(rows.flatMap((row) => (row.entityId ? [row.entityId] : [])));
}

/** Change a task that was added by hand, while it is still to do. */
export function editTask(kind: LifecycleKind, actor: LifecycleActor, input: { taskId: string; task: Omit<TemplateTaskInput, "taskKey" | "code" | "dependsOn"> }): Promise<TaskResult> {
  return changeTask(kind, actor, input.taskId, async (tx, current, row) => {
    if (!isOpen(current.status)) return "This task is already settled. Reopen it first if it needs changing.";
    if (current.submittedAt) return "This is waiting for someone to check it, so it can't be changed now.";
    if (row.employeeId === actor.employeeId) return OWN_CASE;
    if (current.code || !(await handAddedTaskIds(tx, kind, [current.id])).has(current.id)) return TEMPLATE_TASK_FIXED_REASON;
    const task: TemplateTaskInput = { ...input.task, label: input.task.label.trim(), taskKey: current.taskKey ?? current.id, code: null, dependsOn: current.dependsOn };
    delete task.onlyWhen;
    const problems = validateTask(kind, task);
    if (problems.length) return problems.join(" ");
    const owner = await ownerProblem(tx, actor.organizationId, [task]);
    if (owner) return owner;
    const dueChanged = task.dueAnchor !== current.dueAnchor || (task.dueAnchor ? task.dueOffsetDays : null) !== (current.dueAnchor ? current.dueOffsetDays : null);
    const ownerChanged = task.ownerKind !== current.ownerKind || task.ownerId !== current.ownerId;
    const data: Prisma.EmployeeOnboardingTaskUncheckedUpdateInput = {
      label: task.label, instructions: task.instructions, mandatory: task.mandatory, neededBy: task.neededBy,
      ownerKind: task.ownerKind, ownerId: task.ownerId, requirementKeys: task.requirementKeys, needsCheck: task.needsCheck, waivable: task.waivable,
      dueAnchor: task.dueAnchor, dueOffsetDays: task.dueAnchor ? task.dueOffsetDays : null,
      // A date set by hand stays unless the due time itself was changed.
      ...(dueChanged ? { dueAt: anchoredDueAt(task, row) } : {}),
      // Given to a department or role: it waits for one of them to take it.
      ...(ownerChanged ? { assigneeUserId: task.ownerKind ? null : (current.assigneeUserId ?? actor.userId) } : {}),
    };
    const renamed = task.label !== current.label;
    return {
      data, action: "UPDATE",
      description: renamed ? `Changed "${current.label}" to "${task.label}".` : `Changed "${task.label}".`,
      message: "Task saved.",
    };
  });
}

/**
 * Delete a task that was added by hand by mistake. It must not be done or
 * waiting for a check; a waived one can go. The audit log keeps a copy.
 */
export async function deleteTask(kind: LifecycleKind, actor: LifecycleActor, taskId: string): Promise<TaskResult> {
  return prisma.$transaction(async (tx) => {
    const table = taskTable(tx, kind);
    const found = await table.findFirst({ where: { id: taskId, case: { organizationId: actor.organizationId } }, select: { caseId: true } });
    if (!found) return refuse("We couldn't find this task. It may have been deleted — refresh the page.");
    await lockCase(tx, found.caseId);
    const [task, row] = [await table.findUniqueOrThrow({ where: { id: taskId } }), await readCase(tx, kind, found.caseId)];
    if (!row || !caseIsOpen(row.status)) return refuse(CLOSED_MESSAGE);
    if (row.employeeId === actor.employeeId) return refuse(OWN_CASE);
    if (task.code || !(await handAddedTaskIds(tx, kind, [task.id])).has(task.id)) return refuse(TEMPLATE_TASK_FIXED_REASON);
    if (task.status === "COMPLETED") return refuse("This task is done, so it stays on the record.");
    if (task.submittedAt) return refuse("This is waiting for someone to check it, so it can't be deleted now.");
    const waitedOnBy = task.taskKey ? await table.count({ where: { caseId: row.id, dependsOn: { has: task.taskKey } } }) : 0;
    if (waitedOnBy > 0) return refuse("Another task waits for this one, so it can't be deleted.");
    await table.delete({ where: { id: task.id } });
    const caseStatus = await recomputeCase(tx, kind, row.id);
    const plain = (v: object) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
    await auditTask(tx, kind, {
      actor, organizationId: row.organizationId, taskId: task.id, action: "DELETE",
      description: `Deleted "${task.label}" from this case (added by mistake).`,
      before: plain(task), after: { caseStatus },
    });
    return { ok: true, message: "Task deleted." };
  });
}
