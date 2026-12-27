import { NotificationSeverity, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { todayIsoDate } from "@/src/lib/today";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { leaveDocumentNoticeDue, leaveDocumentStatus } from "@/src/modules/hr/lib/leave-document-rules";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

const LIVE = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] as const;

function iso(value: Date) {
  return value.toISOString().slice(0, 10);
}

/**
 * Missing leave documents (leave rules): remind the person every few days
 * until the due date, then tell them and HR once that it is overdue. Fixed
 * notification ids, so running twice sends nothing twice. Only requests
 * judged by the leave rules (with a saved evaluation) and with a due date.
 */
export async function notifyLeaveDocumentReminders(options: { today?: string } = {}) {
  const today = options.today ?? todayIsoDate();
  const result = { considered: 0, reminded: 0, overdue: 0 };
  const requests = await prisma.leaveRequest.findMany({
    where: {
      status: { in: [...LIVE] },
      evaluation: { not: Prisma.DbNull },
      documentWaivedAt: null,
      physicalDocumentReceivedAt: null,
      attachments: { none: {} },
    },
    select: {
      id: true,
      organizationId: true,
      requestNumber: true,
      startDate: true,
      endDate: true,
      requestedQuantity: true,
      submittedAt: true,
      createdAt: true,
      evaluation: true,
      leaveTypeLabel: true,
      leaveType: { select: { name: true } },
      employee: {
        select: {
          firstName: true,
          lastName: true,
          user: { select: { id: true, email: true, firstName: true, lastName: true, isActive: true } },
        },
      },
    },
  });
  const hrByOrg = new Map<string, Awaited<ReturnType<typeof findUsersWithPermission>>>();

  for (const request of requests) {
    const documents = leaveDocumentStatus({
      evaluation: request.evaluation,
      legacy: { requiresDocument: false, documentRequiredAfter: null, requestedQuantity: request.requestedQuantity.toString() },
      attachmentCount: 0,
      physicalDocumentReceived: false,
      waived: false,
    });
    if (!documents.outstanding || !documents.dueOn) continue;
    result.considered += 1;
    const sent = iso(request.submittedAt ?? request.createdAt);
    const start = iso(request.startDate);
    const due = leaveDocumentNoticeDue({
      dueOn: documents.dueOn,
      sentOn: sent > start ? sent : start,
      reminderDays: documents.reminderDays,
      today,
    });
    if (!due) continue;

    const what = documents.documentKinds.join(", ") || "Supporting document";
    const leave = `${leaveRequestTypeName(request)}${request.requestNumber ? ` ${request.requestNumber}` : ""} (${iso(request.startDate)} to ${iso(request.endDate)})`;
    const dueText = new Date(`${documents.dueOn}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const person = request.employee.user?.isActive ? request.employee.user : null;
    const name = `${request.employee.firstName} ${request.employee.lastName}`.trim();

    if (due.kind === "remind") {
      if (!person) continue;
      await createSystemNotification({
        id: `leave-doc:${request.id}:remind:${due.number}`,
        title: `${what} still needed`,
        message: `Your ${leave} still needs: ${what.toLowerCase()}. Add it on the request by ${dueText}.`,
        severity: NotificationSeverity.WARNING,
        moduleKey: "hr",
        actionUrl: `/people/leave/${request.id}`,
        relatedType: "LeaveRequest",
        relatedId: request.id,
        recipients: [{ userId: person.id, email: person.email, name: `${person.firstName} ${person.lastName}` }],
      });
      result.reminded += 1;
      continue;
    }

    let hr = hrByOrg.get(request.organizationId);
    if (!hr) {
      hr = await findUsersWithPermission(request.organizationId, "leave.manage");
      hrByOrg.set(request.organizationId, hr);
    }
    const recipients = [
      ...(person ? [{ userId: person.id, email: person.email, name: `${person.firstName} ${person.lastName}` }] : []),
      ...hr.filter((user) => user.id !== person?.id).map((user) => ({ userId: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` })),
    ];
    if (recipients.length === 0) continue;
    await createSystemNotification({
      id: `leave-doc:${request.id}:overdue`,
      title: `${what} overdue`,
      message: `${name}'s ${leave} needed ${what.toLowerCase()} by ${dueText}, and it has not come in. HR can add it, record a paper copy or, where allowed, waive it.`,
      severity: NotificationSeverity.WARNING,
      moduleKey: "hr",
      actionUrl: `/people/leave/${request.id}`,
      relatedType: "LeaveRequest",
      relatedId: request.id,
      recipients,
    });
    result.overdue += 1;
  }
  return result;
}
