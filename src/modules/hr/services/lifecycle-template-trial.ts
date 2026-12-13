/** Try a template on somebody before it is published. Reads only. */
import { prisma } from "@/lib/prisma";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { userNames } from "@/src/lib/user-names";
import { tasksFor, taskSteps } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import { anchoredDueAt, findCircle, type TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { conditionPerson } from "@/src/modules/hr/services/lifecycle-condition-person";
import { resolveTaskUsers } from "@/src/modules/hr/services/lifecycle-task-owners";

export type TrialTask = { taskKey: string; label: string; mandatory: boolean; who: string; /** Nobody could see it. */ nobody: boolean; due: string | null };
export type TrialResult = { ok: false; message: string } | { ok: true; person: string; steps: TrialTask[][]; leftOut: string[] };

export async function tryTemplate(organizationId: string, input: { kind: LifecycleKind; tasks: TemplateTaskInput[]; employeeId: string; date: string }): Promise<TrialResult> {
  if (findCircle(input.tasks)) return { ok: false, message: "Some tasks wait for each other. Put that right first." };
  const employee = await prisma.employee.findFirst({ where: { id: input.employeeId, organizationId, AND: staffOnlyEmployeeWhere() }, select: { id: true, firstName: true, lastName: true } });
  if (!employee) return { ok: false, message: "Choose a person." };
  const start = /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? new Date(`${input.date}T00:00:00.000Z`) : null;
  if (!start || Number.isNaN(start.getTime())) return { ok: false, message: "Choose a date." };
  const kept = tasksFor(input.tasks, await conditionPerson(prisma, employee.id));
  const keptKeys = new Set(kept.map((t) => t.taskKey));
  const owned = kept.filter((t) => t.ownerKind);
  const users = await resolveTaskUsers(organizationId, owned.map((t) => ({ id: t.taskKey, assigneeUserId: null, ownerKind: t.ownerKind, ownerId: t.ownerId, employeeId: employee.id })));
  const names = await userNames([...users.values()].flat());
  const openedAt = new Date();
  const show = (t: TemplateTaskInput): TrialTask => {
    const people = (users.get(t.taskKey) ?? []).flatMap((id) => names.get(id) ?? []);
    const nobody = t.ownerKind != null && people.length === 0;
    return {
      taskKey: t.taskKey, label: t.label, mandatory: t.mandatory, nobody,
      who: !t.ownerKind ? "The HR officer on the case" : nobody ? "Nobody can do this yet" : people.length > 3 ? `${people.slice(0, 3).join(", ")} and ${people.length - 3} more` : people.join(", "),
      due: t.dueAnchor ? (anchoredDueAt(t, { openedAt, start })?.toISOString().slice(0, 10) ?? null) : null,
    };
  };
  return { ok: true, person: `${employee.firstName} ${employee.lastName}`, steps: taskSteps(kept).map((s) => s.map(show)), leftOut: input.tasks.filter((t) => !keptKeys.has(t.taskKey)).map((t) => t.label) };
}
