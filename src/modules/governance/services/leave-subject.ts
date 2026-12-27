/** Leave on the governance engine: what a leave request is, and what each outcome does. */
import { LeaveRequestStatus } from "@/generated/prisma/client";
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { formatDisplayDate } from "@/src/lib/format";
import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { dayNumber } from "@/src/modules/governance/lib/model";
import { leaveGate, staffingFor } from "@/src/modules/governance/services/leave-checks";
import type { WorkflowSubject } from "@/src/modules/governance/services/subjects";
import { leaveDocumentHold } from "@/src/modules/hr/services/leave-document-hold";
import { settleLeaveBalance } from "@/src/modules/hr/services/settle-leave-balance";

const OPEN: LeaveRequestStatus[] = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"];
const AWAY: LeaveRequestStatus[] = ["APPROVED", "RECEIVED"];

export const leaveSubject: WorkflowSubject = {
  subjectType: "LeaveRequest",
  manageCapability: "leave.manage",

  async load(tx, id) {
    const r = await tx.leaveRequest.findUnique({
      where: { id },
      include: {
        leaveType: { select: { name: true, category: true, isPaid: true } },
        employee: { select: { firstName: true, lastName: true, departmentId: true, user: { select: { id: true } } } },
        _count: { select: { attachments: true } },
      },
    });
    if (!r) return null;
    const colleagues = r.employee.departmentId
      ? await tx.leaveRequest.findMany({
          where: { organizationId: r.organizationId, employeeId: { not: r.employeeId }, employee: { departmentId: r.employee.departmentId }, status: { in: AWAY }, startDate: { lte: r.endDate }, endDate: { gte: r.startDate } },
          select: { employeeId: true },
          distinct: ["employeeId"],
        })
      : [];
    const days = Number(r.requestedQuantity);
    const staffing = await staffingFor(tx, { departmentId: r.employee.departmentId, employeeId: r.employeeId, from: r.startDate, to: r.endDate });
    return {
      organizationId: r.organizationId,
      requestType: leaveRequestType(r.leaveType.category),
      subjectEmployeeId: r.employeeId,
      positionId: null,
      days,
      amount: null,
      facts: {
        leaveCategory: r.leaveType.category,
        hasDocument: r._count.attachments > 0 || r.physicalDocumentReceivedAt != null,
        isPaid: r.leaveType.isPaid,
        overlapping: colleagues.length,
        belowMinimumStaffing: staffing.belowMinimum,
        noticeDays: dayNumber(r.startDate) - dayNumber(r.submittedAt ?? r.createdAt),
      },
      label: `${leaveRequestTypeName(r)} ${r.requestNumber ?? "request"}`,
      detail: `${formatDisplayDate(r.startDate)} to ${formatDisplayDate(r.endDate)} (${days} ${days === 1 ? "day" : "days"})`,
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
      employeeUserId: r.employee.user?.id ?? null,
      actionUrl: `/people/leave/${r.id}`,
      moduleKey: "hr",
      open: OPEN.includes(r.status),
    };
  },

  // The leave checks, then a needed document that is still missing (leave rules: BEFORE_FINAL).
  beforeFinal: async (tx, id) => (await leaveGate(tx, id)) ?? leaveDocumentHold(tx, id),

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const request = await tx.leaveRequest.findUniqueOrThrow({
      where: { id },
      include: { leaveType: { select: { name: true } }, leaveBalance: { select: { id: true } } },
    });
    const what = `Your ${leaveRequestTypeName(request)} request ${request.requestNumber ?? ""} for ${formatDisplayDate(request.startDate)} to ${formatDisplayDate(request.endDate)}`.replace(/\s+/g, " ");
    const because = comment ? ` Reason: ${comment}` : "";
    // Withdrawing and cancelling are done by the leave actions themselves.
    if (outcome === "CANCELLED") return { title: "Leave request cancelled", message: `${what} was cancelled.${because}`, severity: "INFORMATION" };

    const data =
      outcome === "APPROVED" ? { status: LeaveRequestStatus.APPROVED, approvedAt: now }
      : outcome === "REJECTED" ? { status: LeaveRequestStatus.REJECTED, rejectedAt: now }
      : outcome === "RETURNED" ? { status: LeaveRequestStatus.RETURNED }
      : { status: LeaveRequestStatus.RECEIVED, receivedAt: now };
    const moved = await tx.leaveRequest.updateMany({
      where: { id, status: { in: OPEN } },
      data: { ...data, finalDecisionByUserId: actorUserId, finalDecisionComment: comment },
    });
    if (moved.count !== 1) throw new Error("This leave request is no longer open.");

    const settled = outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED";
    // A notification-only route has no signer: the ledger names who submitted it.
    const ledgerUserId = actorUserId ?? request.createdByUserId;
    if (!ledgerUserId) throw new Error("Nobody is recorded for this leave request.");
    await settleLeaveBalance(tx, request, {
      movement: settled ? "approve" : "release",
      actorUserId: ledgerUserId,
      now,
      because: outcome === "APPROVED" ? "approved" : outcome === "REJECTED" ? "rejected" : outcome === "RETURNED" ? "returned" : "recorded",
    });
    const balance = request.leaveBalance
      ? await tx.employeeLeaveBalance.findUnique({ where: { id: request.leaveBalance.id }, select: { availableBalance: true } })
      : null;
    const left = settled && balance ? ` You have ${Number(balance.availableBalance)} days left.` : "";
    switch (outcome) {
      case "APPROVED":
        return { title: "Leave approved", message: `${what} was approved.${left}`, severity: "SUCCESS" };
      case "REJECTED":
        return { title: "Leave not approved", message: `${what} was not approved.${because}`, severity: "WARNING" };
      case "RETURNED":
        return { title: "Leave returned for correction", message: `${what} was sent back to you to correct.${because}`, severity: "WARNING" };
      case "ACKNOWLEDGED":
        return { title: "Leave recorded", message: `${what} was received and recorded.${left}`, severity: "SUCCESS" };
      default:
        return { title: "Leave recorded", message: `${what} was recorded. No approval was needed.${left}`, severity: "SUCCESS" };
    }
  },
};
