import "server-only";

import { prisma } from "@/lib/prisma";
import { isAppraisalStage, joinSentKeys, parseSentKeys, remindersDue } from "@/src/modules/appraisals/lib/appraisal-flow";
import { APPRAISAL_RELATED_TYPE, notifyAppraisal } from "@/src/modules/appraisals/services/appraisal-notifications";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";

export type AppraisalRoundReminderResult = { considered: number; notified: number };

const STEP_TEXT: Record<string, string> = {
  self: "your self-rating",
  rate: "your supervisor ratings",
  final: "the final ratings",
  review: "your review of the final ratings",
  query: "your answer to the employee's query",
  sign: "your signature",
};

/**
 * Round appraisals: remind the employee or supervisor 7, 3 and 1 days before
 * the step's due date, and once when it is overdue. Each reminder is sent
 * once (keys kept on the appraisal).
 */
export async function notifyAppraisalRoundReminders(now = new Date()): Promise<AppraisalRoundReminderResult> {
  const today = isoDateInTimeZone(now);
  const rows = await prisma.performanceAppraisal.findMany({
    where: {
      roundId: { not: null },
      stage: { in: ["RATING", "FINALISING", "EMPLOYEE_REVIEW", "QUERIED", "SIGN_OFF"] },
      employee: { isArchived: false, ...staffOnlyEmployeeWhere() },
    },
    select: {
      id: true,
      title: true,
      stage: true,
      supervisorUserId: true,
      selfDueDate: true,
      supervisorDueDate: true,
      employeeSubmittedAt: true,
      supervisorSubmittedAt: true,
      employeeAcknowledgedAt: true,
      supervisorSignedAt: true,
      lastReminderKey: true,
      governed: true,
      round: { select: { completeByDate: true } },
      employee: { select: { organizationId: true, firstName: true, lastName: true, user: { select: { id: true } } } },
    },
  });
  // On a Workflow Studio route only whoever has the stage now is reminded.
  const waiting = await prisma.workflowTask.findMany({ where: { status: "PENDING", instance: { subjectType: APPRAISAL_RELATED_TYPE, subjectId: { in: rows.filter((r) => r.governed).map((r) => r.id) } } }, select: { remindedAt: true, assigneeUserId: true, instance: { select: { subjectId: true } } } });
  const hasStage = (id: string, userId: string | null) => waiting.some((t) => t.instance.subjectId === id && t.assigneeUserId === userId
    // The stage's own reminder just went: this one waits a day.
    && (!t.remindedAt || now.getTime() - t.remindedAt.getTime() >= 20 * 3_600_000));
  let notified = 0;
  for (const row of rows) {
    if (!isAppraisalStage(row.stage)) continue;
    const sent = parseSentKeys(row.lastReminderKey);
    const due = remindersDue({
      stage: row.stage,
      employeeSubmitted: Boolean(row.employeeSubmittedAt),
      supervisorSubmitted: Boolean(row.supervisorSubmittedAt),
      employeeSigned: Boolean(row.employeeAcknowledgedAt),
      supervisorSigned: Boolean(row.supervisorSignedAt),
      selfDueDate: row.selfDueDate?.toISOString() ?? null,
      supervisorDueDate: row.supervisorDueDate?.toISOString() ?? null,
      completeByDate: row.round?.completeByDate?.toISOString() ?? null,
      today,
      sent,
    });
    if (!due.length) continue;
    const employeeName = `${row.employee.firstName} ${row.employee.lastName}`.trim();
    for (const reminder of due) {
      const userId = reminder.target === "employee" ? (row.employee.user?.id ?? null) : row.supervisorUserId;
      if (row.governed && !hasStage(row.id, userId)) continue;
      const step = STEP_TEXT[reminder.key.split(":")[1] ?? ""] ?? "your step";
      const when = reminder.daysLeft < 0 ? "is overdue" : reminder.daysLeft === 1 ? "is due tomorrow" : `is due in ${reminder.daysLeft} days`;
      if (userId) {
        await notifyAppraisal({
          organizationId: row.employee.organizationId,
          appraisalId: row.id,
          to: [{ userId }],
          title: reminder.target === "employee" ? `Appraisal: ${step} ${when}` : `Appraisal for ${employeeName}: ${step} ${when}`,
          message: `${row.title}. Open the appraisal to carry on.`,
        });
        notified += 1;
      }
      sent.add(reminder.key);
    }
    await prisma.performanceAppraisal.update({ where: { id: row.id }, data: { lastReminderKey: joinSentKeys(sent) }, select: { id: true } });
  }
  return { considered: rows.length, notified: notified + (await remindFollowUps(now)) };
}

const FOLLOW_UP_NOTICE_DAYS = 3;

/** Once, shortly before a follow-up is due, to the person it is with. */
export async function remindFollowUps(now = new Date()): Promise<number> {
  const until = new Date(new Date(`${isoDateInTimeZone(now)}T00:00:00.000Z`).getTime() + FOLLOW_UP_NOTICE_DAYS * 86_400_000);
  const due = await prisma.appraisalFollowUp.findMany({
    where: { doneAt: null, remindedAt: null, dueOn: { lte: until }, ownerUserId: { not: null }, appraisal: { stage: { not: "CANCELLED" }, employee: { isArchived: false, ...staffOnlyEmployeeWhere() } } },
    include: { appraisal: { select: { id: true, title: true, employee: { select: { organizationId: true, firstName: true, lastName: true } } } } },
  });
  for (const f of due) {
    const e = f.appraisal.employee;
    await notifyAppraisal({ organizationId: e.organizationId, appraisalId: f.appraisal.id, to: [{ userId: f.ownerUserId }], title: `Follow-up due ${formatDisplayDate(f.dueOn.toISOString().slice(0, 10))}: ${e.firstName} ${e.lastName}`, message: `${f.title}. From ${f.appraisal.title}.` });
    await prisma.appraisalFollowUp.update({ where: { id: f.id }, data: { remindedAt: now } });
  }
  return due.length;
}
