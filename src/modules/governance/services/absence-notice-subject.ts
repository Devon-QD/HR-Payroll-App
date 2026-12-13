/**
 * Telling the office about an absence, on its own workflow. It is a message
 * someone signs for, not leave: it never reserves or takes days.
 */
import { formatDisplayDate } from "@/src/lib/format";
import { dayNumber } from "@/src/modules/governance/lib/model";
import { staffingFor } from "@/src/modules/governance/services/leave-checks";
import type { Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";

export const ABSENCE_NOTICE = "AbsenceNotice";
export const NOTICE_TYPE = "leave.notice";
export const NOTICE_KINDS = ["SICK", "FAMILY", "OTHER"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export const NOTICE_LABEL: Record<NoticeKind, string> = { SICK: "Sick", FAMILY: "Family or emergency", OTHER: "Other reason" };

export const noticeDates = (from: Date, to: Date | null) => (to == null ? `from ${formatDisplayDate(from)}, return not known yet` : to.getTime() === from.getTime() ? formatDisplayDate(from) : `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`);

const find = (tx: Tx, id: string) => tx.absenceNotice.findUnique({ where: { id }, include: { employee: { select: { firstName: true, lastName: true, departmentId: true, user: { select: { id: true } } } } } });

export const absenceNoticeSubject: WorkflowSubject = {
  subjectType: ABSENCE_NOTICE,
  manageCapability: "leave.manage",

  async load(tx, id) {
    const n = await find(tx, id);
    if (!n) return null;
    const staffing = await staffingFor(tx, { departmentId: n.employee.departmentId, employeeId: n.employeeId, from: n.startDate, to: n.lastDate ?? n.startDate });
    return {
      organizationId: n.organizationId,
      requestType: NOTICE_TYPE,
      subjectEmployeeId: n.employeeId,
      positionId: null,
      days: null,
      amount: null,
      facts: { leaveCategory: n.kind === "SICK" ? "SICK" : "OTHER", belowMinimumStaffing: staffing.belowMinimum, noticeDays: dayNumber(n.startDate) - dayNumber(n.createdAt) },
      label: "Absence notice",
      // The reason stays on the record itself, out of messages and emails.
      detail: noticeDates(n.startDate, n.lastDate),
      employeeName: `${n.employee.firstName} ${n.employee.lastName}`,
      employeeUserId: n.employee.user?.id ?? null,
      actionUrl: `/people/leave/absences/${n.id}`,
      moduleKey: "hr",
      open: n.status === "PENDING",
    };
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const n = await find(tx, id);
    if (!n) throw new Error("This absence notice no longer exists.");
    const received = outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED";
    const status = received ? "RECEIVED" : outcome;
    const closed = await tx.absenceNotice.updateMany({ where: { id, status: "PENDING" }, data: { status, closedAt: now } });
    if (closed.count !== 1) throw new Error("This absence notice is no longer open.");
    await tx.auditEvent.create({ data: { userId: actorUserId ?? n.reportedByUserId, organizationId: n.organizationId, moduleKey: "hr", action: "UPDATE", entityType: ABSENCE_NOTICE, entityId: id, description: `Absence notice ${received ? "received" : outcome.toLowerCase()}.`, oldValues: { status: "PENDING" }, newValues: { status } } });
    const when = noticeDates(n.startDate, n.lastDate);
    const because = comment ? ` Reason: ${comment}` : "";
    if (received) return { title: "Absence notice received", message: `Your absence, ${when}, is on record. This is not a leave application, so apply for leave as well.`, severity: "SUCCESS" };
    return { title: `Absence notice ${outcome === "REJECTED" ? "not accepted" : outcome === "RETURNED" ? "sent back" : "withdrawn"}`, message: `Your absence notice, ${when}, was ${outcome === "REJECTED" ? "not accepted" : outcome === "RETURNED" ? "sent back to you. Correct it and send it again" : "withdrawn"}.${because}`, severity: outcome === "CANCELLED" ? "INFORMATION" : "WARNING" };
  },
};
