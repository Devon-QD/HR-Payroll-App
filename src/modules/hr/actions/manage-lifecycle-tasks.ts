"use server";

/** Task and template changes from the onboarding and exit screens. */
import { revalidatePath } from "next/cache";

import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { getUserCapabilities, requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { DueAnchor, NeededBy, OwnerKind, TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { parseCondition } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import { tryTemplate, type TrialResult } from "@/src/modules/hr/services/lifecycle-template-trial";
import { finishOwnTask, reportOwnTask } from "@/src/modules/hr/services/lifecycle-task-owners";
import * as tasks from "@/src/modules/hr/services/lifecycle-tasks";
import { publishTemplate, retireTemplate, type SaveTemplateInput, type SaveTemplateResult } from "@/src/modules/hr/services/lifecycle-template-admin";

type Result = tasks.TaskResult;
const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const isKind = (value: unknown): value is LifecycleKind => value === "onboarding" || value === "offboarding";
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, 80) : []);

async function withActor<T extends { ok: boolean; message: string }>(work: (actor: tasks.LifecycleActor) => Promise<T>): Promise<T | { ok: false; message: string }> {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await work({ userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() });
  if (result.ok) {
    revalidatePath("/people/employees/[id]/lifecycle", "page");
    revalidatePath("/people/lifecycle", "layout");
    revalidatePath("/notifications");
  }
  return result;
}

export type TaskChange =
  | { do: "defer"; taskId: string; until: string; reason: string }
  | { do: "resume"; taskId: string }
  | { do: "waive"; taskId: string; reason: string }
  | { do: "reopen"; taskId: string; reason: string }
  | { do: "check"; taskId: string; accept: boolean; note: string };

export async function changeLifecycleTask(kind: LifecycleKind, change: TaskChange): Promise<Result> {
  return withActor(async (actor) => {
    const taskId = text(change?.taskId, 60);
    if (!isKind(kind) || !taskId) return { ok: false, message: "We couldn't find this task. It may have been deleted — refresh the page." };
    switch (change.do) {
      case "defer":
        return tasks.deferTask(kind, actor, { taskId, until: text(change.until, 10), reason: text(change.reason), today: todayIsoDate() });
      case "resume":
        return tasks.resumeTask(kind, actor, taskId);
      case "waive":
        return tasks.waiveTask(kind, actor, { taskId, reason: text(change.reason) });
      case "reopen":
        return tasks.reopenTask(kind, actor, { taskId, reason: text(change.reason) });
      case "check":
        return tasks.checkTask(kind, actor, { taskId, accept: change.accept === true, note: text(change.note) });
      default:
        return { ok: false, message: "That can't be done here." };
    }
  });
}

/** Only known fields, with known types, reach the rules. */
function cleanTask(raw: TemplateTaskInput): TemplateTaskInput {
  const ownerKind = (text(raw?.ownerKind, 20) || null) as OwnerKind | null;
  const dueAnchor = (text(raw?.dueAnchor, 20) || null) as DueAnchor | null;
  return {
    taskKey: text(raw?.taskKey, 60), code: text(raw?.code, 60) || null, label: text(raw?.label, 161), instructions: text(raw?.instructions, 2001) || null,
    mandatory: raw?.mandatory !== false, neededBy: text(raw?.neededBy, 20) as NeededBy, ownerKind,
    ownerId: ownerKind === "DEPARTMENT" || ownerKind === "ROLE" ? text(raw.ownerId, 60) || null : null,
    requirementKeys: strings(raw?.requirementKeys), dependsOn: strings(raw?.dependsOn), needsCheck: raw?.needsCheck === true, waivable: raw?.waivable !== false,
    dueAnchor, dueOffsetDays: dueAnchor ? Number(raw.dueOffsetDays) : null, onlyWhen: parseCondition(raw?.onlyWhen),
  };
}

export async function addLifecycleTask(kind: LifecycleKind, caseId: string, task: TemplateTaskInput): Promise<Result> {
  return withActor(async (actor) => {
    if (!isKind(kind)) return { ok: false, message: "We couldn't find this case. It may have been deleted — refresh the page." };
    const id = text(caseId, 60);
    const result = await tasks.addTask(kind, actor, { caseId: id, task: cleanTask(task) });
    // What it is tied to may already be in place.
    if (result.ok) await tasks.reconcileCase(kind, id).catch((error) => console.error("[lifecycle] not brought up to date yet:", error));
    return result;
  });
}

/** Change a task that was added by hand to this case (template tasks are waive-only). */
export async function editLifecycleTask(kind: LifecycleKind, taskId: string, task: TemplateTaskInput): Promise<Result> {
  return withActor(async (actor) => {
    const id = text(taskId, 60);
    if (!isKind(kind) || !id) return { ok: false, message: "We couldn't find this task. It may have been deleted — refresh the page." };
    return tasks.editTask(kind, actor, { taskId: id, task: cleanTask(task) });
  });
}

/** Delete a task that was added by hand by mistake (template tasks are waive-only). */
export async function deleteLifecycleTask(kind: LifecycleKind, taskId: string): Promise<Result> {
  return withActor(async (actor) => {
    const id = text(taskId, 60);
    if (!isKind(kind) || !id) return { ok: false, message: "We couldn't find this task. It may have been deleted — refresh the page." };
    const allowed = await assertRecordDeletionAllowed(actor.organizationId);
    if (!allowed.ok) return { ok: false, message: allowed.message };
    return tasks.deleteTask(kind, actor, id);
  });
}

/** For whoever has the task. No HR permission: the service checks it is theirs. */
export async function answerOwnLifecycleTask(kind: LifecycleKind, answer: { do: "done" | "blocked"; taskId: string; note: string }): Promise<Result> {
  const viewer = await getUserCapabilities();
  if (!viewer) return { ok: false, message: "Sign in again to continue." };
  const taskId = text(answer?.taskId, 60);
  if (!isKind(kind) || !taskId) return { ok: false, message: "We couldn't find this task. It may have been deleted — refresh the page." };
  const actor = { userId: viewer.userId, employeeId: viewer.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  const note = text(answer.note);
  const result = answer.do === "done" ? await finishOwnTask(kind, actor, { taskId, note }) : await reportOwnTask(kind, actor, { taskId, reason: note });
  if (result.ok) {
    for (const path of ["/notifications", "/", "/me"]) revalidatePath(path);
    revalidatePath("/people/employees/[id]/lifecycle", "page");
  }
  return result;
}

export async function changeLifecycleDate(kind: LifecycleKind, caseId: string, date: string): Promise<Result> {
  return withActor(async (actor) => (isKind(kind) ? tasks.changeCaseDate(kind, actor, { caseId: text(caseId, 60), date: text(date, 10) }) : { ok: false, message: "We couldn't find this case. It may have been deleted — refresh the page." }));
}

export async function publishLifecycleTemplate(input: SaveTemplateInput): Promise<SaveTemplateResult> {
  return withActor(async (actor): Promise<SaveTemplateResult> => {
    if (!isKind(input?.kind) || !Array.isArray(input.tasks) || input.tasks.length > 200) return { ok: false, message: "Check the template and try again." };
    return publishTemplate(actor, {
      id: text(input.id, 60) || null, kind: input.kind, name: text(input.name, 121), expectedVersion: Number(input.expectedVersion), isDefault: input.isDefault === true,
      match: text(input.match, 40) || null, tasks: input.tasks.map(cleanTask),
    });
  });
}

/** Try the tasks as they are on screen on one person. Saves nothing. */
export async function tryLifecycleTemplate(input: { kind: LifecycleKind; tasks: TemplateTaskInput[]; employeeId: string; date: string }): Promise<TrialResult> {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  if (!isKind(input?.kind) || !Array.isArray(input.tasks) || input.tasks.length > 80) return { ok: false, message: "Check the template and try again." };
  return tryTemplate(await requireSessionOrganizationId(), { kind: input.kind, tasks: input.tasks.map(cleanTask), employeeId: text(input.employeeId, 60), date: text(input.date, 10) });
}

export async function retireLifecycleTemplate(id: string): Promise<SaveTemplateResult> {
  return withActor((actor) => retireTemplate(actor, text(id, 60)));
}
