/** The day a leaver's login closes, set by HR and carried out by the scheduler. */
import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { cameBack, closeLogin, findLogin, loginProblem } from "@/src/modules/hr/services/exit-login";
import { tellExitOwner } from "@/src/modules/hr/services/exit-news";
import { auditTask, lockCase, OPEN_TASK_STATUSES, recomputeCase, type LifecycleActor, type TaskResult } from "@/src/modules/hr/services/lifecycle-tasks";

const dayOf = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

export type AccessChoice = { when: "LAST_DAY" } | { when: "DAY"; day: string } | { when: "BY_HAND" };

/** Until a login is closed, HR may change or drop the day, even after the rest of the exit is finished. */
export async function setAccessEnd(actor: LifecycleActor, caseId: string, choice: AccessChoice): Promise<TaskResult> {
  const refuse = (message: string): TaskResult => ({ ok: false, message });
  return prisma.$transaction(async (tx): Promise<TaskResult> => {
    await lockCase(tx, caseId);
    const row = await tx.employeeOffboardingCase.findFirst({ where: { id: caseId, organizationId: actor.organizationId, status: { not: "CANCELLED" } } });
    if (!row) return refuse("We couldn't find this case. It may have been deleted — refresh the page.");
    if (row.employeeId === actor.employeeId) return refuse("This is your own exit, so someone else has to do this.");
    const user = await findLogin(tx, row);
    if (choice.when !== "BY_HAND") {
      if (!user?.isActive) return refuse("They have no active login to close.");
      const problem = await loginProblem(actor.userId, user, tx);
      if (problem) return refuse(problem);
      if (choice.when === "LAST_DAY" && !row.lastWorkingDate) return refuse("Set their last working day first.");
      if (choice.when === "DAY" && (!/^\d{4}-\d{2}-\d{2}$/.test(choice.day) || Number.isNaN(Date.parse(choice.day)) || choice.day < todayIsoDate())) return refuse("Choose today or a later day. To close it now, use Close their login.");
    }
    const endsOn = choice.when === "BY_HAND" ? null : choice.when === "LAST_DAY" ? row.lastWorkingDate : new Date(`${choice.day}T00:00:00.000Z`);
    await tx.employeeOffboardingCase.update({
      where: { id: row.id },
      data: { accessEndsOn: endsOn, accessFollowsLastDay: choice.when === "LAST_DAY", accessSetByUserId: actor.userId, accessSetAt: new Date(), accessClosedAt: null, accessProblem: null },
    });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: row.organizationId, moduleKey: "hr", action: "SCHEDULE_ACCESS", entityType: "EmployeeOffboardingCase", entityId: row.id,
      description: endsOn ? `Their login closes after ${dayOf(endsOn)}.` : "Their login will be closed by hand.",
      oldValues: { accessEndsOn: dayOf(row.accessEndsOn), followsLastDay: row.accessFollowsLastDay }, newValues: { accessEndsOn: dayOf(endsOn), followsLastDay: choice.when === "LAST_DAY" }, ...actor.audit,
    });
    if (!endsOn) return { ok: true, message: "Saved. Somebody has to close their login by hand." };
    return { ok: true, message: dayOf(endsOn)! < todayIsoDate() ? "Saved. That day has passed, so their login closes within 15 minutes." : `Saved. Their login closes at the end of ${formatDisplayDate(endsOn)}.` };
  });
}

/**
 * Closes every login whose last day has passed, whatever else is outstanding.
 * A protected account is left open and HR is told once. Someone taken on again
 * after the exit was finished keeps their login.
 */
export async function closeDueLogins(today = todayIsoDate()): Promise<{ due: number; closed: number; stopped: number; failed: number }> {
  const due = await prisma.employeeOffboardingCase.findMany({
    where: { status: { not: "CANCELLED" }, accessEndsOn: { lt: new Date(`${today}T00:00:00.000Z`) }, accessClosedAt: null },
    select: { id: true },
  });
  const result = { due: due.length, closed: 0, stopped: 0, failed: 0 };
  for (const { id } of due) {
    try {
      const outcome = await prisma.$transaction(async (tx) => {
        await lockCase(tx, id);
        const row = await tx.employeeOffboardingCase.findUnique({ where: { id }, include: { tasks: { where: { code: "REVOKE_ACCESS", status: { in: [...OPEN_TASK_STATUSES] } } } } });
        if (!row || row.status === "CANCELLED" || row.accessClosedAt || !row.accessEndsOn || dayOf(row.accessEndsOn)! >= today) return null;
        const record = (action: string, description: string, userId: string | null = null) =>
          recordAuditEvent(tx, { userId: null, organizationId: row.organizationId, moduleKey: "hr", action, entityType: "EmployeeOffboardingCase", entityId: row.id, description, oldValues: null, newValues: { accessEndsOn: dayOf(row.accessEndsOn), setByUserId: row.accessSetByUserId, userId } });
        if (row.status === "COMPLETED" && (await cameBack(tx, row.employeeId, row.completedAt ?? row.openedAt))) {
          await tx.employeeOffboardingCase.update({ where: { id }, data: { accessEndsOn: null, accessFollowsLastDay: false } });
          await record("KEEP_ACCESS", "They were taken on again, so their login was not closed.");
          return null;
        }
        const user = await findLogin(tx, row);
        const problem = user?.isActive ? await loginProblem(row.accessSetByUserId, user, tx) : null;
        if (problem) {
          if (problem !== row.accessProblem) {
            await tx.employeeOffboardingCase.update({ where: { id }, data: { accessProblem: problem } });
            await record("ACCESS_NOT_CLOSED", `Their login could not be closed: ${problem}`, user!.id);
          }
          return { row, problem, tell: problem !== row.accessProblem };
        }
        const closed = await closeLogin(tx, { caseId: row.id, organizationId: row.organizationId, employeeId: row.employeeId });
        await record("CLOSE_ACCESS", "Their login was closed on the day that was set.", closed);
        for (const task of row.tasks) {
          await tx.employeeOffboardingTask.update({ where: { id: task.id }, data: { status: "COMPLETED", completedAt: new Date(), completedByUserId: null, settledBySystem: true } });
          await auditTask(tx, "offboarding", { actor: null, organizationId: row.organizationId, taskId: task.id, action: "SETTLE", description: `"${task.label}" was done on the day that was set.` });
        }
        if (row.tasks.length) await recomputeCase(tx, "offboarding", row.id);
        return { row, problem: null, tell: closed != null };
      });
      if (!outcome) continue;
      if (outcome.problem) result.stopped += 1;
      else result.closed += 1;
      if (outcome.tell) {
        await tellExitOwner(id, outcome.problem
          ? { title: "A leaver's login could not be closed", text: (name) => `${name}'s login is still open. ${outcome.problem}`, severity: NotificationSeverity.CRITICAL }
          : { title: "A leaver's login was closed", text: (name) => `${name}'s login closed on the day that was set.` });
      }
    } catch (error) {
      result.failed += 1;
      console.error(`[exit] the login for case ${id} could not be closed:`, error);
    }
  }
  return result;
}
