import "server-only";

import { prisma } from "@/lib/prisma";
import { isAppraisalStage, joinSentKeys, parseSentKeys, remindersDue } from "@/src/modules/appraisals/lib/appraisal-flow";
import { notifyAppraisal } from "@/src/modules/appraisals/services/appraisal-notifications";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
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
      round: { select: { completeByDate: true } },
      employee: { select: { organizationId: true, firstName: true, lastName: true, user: { select: { id: true } } } },
    },
  });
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
  return { considered: rows.length, notified };
}
