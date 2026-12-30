/** Leave on the governance engine: what a leave request is, and what each outcome does. */
import { LeaveRequestStatus } from "@/generated/prisma/client";
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { formatDisplayDate } from "@/src/lib/format";
import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { factKey } from "@/src/modules/governance/lib/graph";
import { dayNumber } from "@/src/modules/governance/lib/model";
import { leaveGate, staffingFor } from "@/src/modules/governance/services/leave-checks";
import type { Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";
import { parseLeaveEvaluation, ruleWindow, type LeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import { leaveDocumentHold } from "@/src/modules/hr/services/leave-document-hold";
import { settleLeaveBalance } from "@/src/modules/hr/services/settle-leave-balance";

const OPEN: LeaveRequestStatus[] = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"];
const AWAY: LeaveRequestStatus[] = ["APPROVED", "RECEIVED"];

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** What the leave rules check found, as facts. Requests from before it existed have none. */
export function leaveRuleFacts(e: LeaveEvaluation | null, days: number) {
  return { consecutiveDays: e?.absence.chargeableDays ?? days, availableBalance: e?.ordinary.available ?? null, balanceAfter: e?.ordinary.remainingAfter ?? null, documentNeeded: e?.documents.required ?? null };
}

/** Days of this leave type starting in the period, waiting and agreed ones, this request included. */
export async function daysTaken(tx: Tx, r: { employeeId: string; leaveTypeId: string; startDate: Date; endDate: Date; leaveBalance: { cycleStart: Date; cycleEnd: Date } | null; /** The days as they would be, for a change not made yet. */ instead?: { requestId: string; days: number } }, months: number | null): Promise<number> {
  // The same period the leave rules count over.
  const window = ruleWindow({ period: months ? "LAST_MONTHS" : "LEAVE_YEAR", periodMonths: months }, { startDate: iso(r.startDate), endDate: iso(r.endDate) }, r.leaveBalance && { start: iso(r.leaveBalance.cycleStart), end: iso(r.leaveBalance.cycleEnd) });
  const sum = await tx.leaveRequest.aggregate({
    where: { employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, status: { in: [...OPEN, ...AWAY] }, startDate: { gte: new Date(`${window.start}T00:00:00.000Z`), lte: new Date(`${window.end}T00:00:00.000Z`) }, ...(r.instead ? { id: { not: r.instead.requestId } } : {}) },
    _sum: { requestedQuantity: true },
  });
  return Math.round((Number(sum._sum.requestedQuantity ?? 0) + (r.instead?.days ?? 0)) * 100) / 100;
}

export const leaveSubject: WorkflowSubject = {
  subjectType: "LeaveRequest",
  manageCapability: "leave.manage",
  tellsManagers: true,

  async load(tx, id) {
    const r = await tx.leaveRequest.findUnique({
      where: { id },
      include: {
        // An event in force makes the name of the leave private, as in getPrivateLeaveTypeIds.
        leaveType: { select: { name: true, category: true, isPaid: true, eventVersions: { where: { status: "ACTIVATED" }, select: { id: true }, take: 1 } } },
        employee: { select: { firstName: true, lastName: true, departmentId: true, user: { select: { id: true } } } },
        injuryReport: { select: { status: true } },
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
    const checked = parseLeaveEvaluation(r.evaluation);
    const staffing = await staffingFor(tx, { departmentId: r.employee.departmentId, employeeId: r.employeeId, from: r.startDate, to: r.endDate });
    return {
      organizationId: r.organizationId,
      requestType: leaveRequestType(r.leaveType.category, r.leaveTypeId),
      subjectEmployeeId: r.employeeId,
      positionId: null,
      days,
      amount: null,
      facts: {
        leaveCategory: r.leaveType.category,
        leaveType: r.leaveTypeId,
        // As worked out by the leave rules when it was sent in.
        ...leaveRuleFacts(checked, days),
        hasDocument: r._count.attachments > 0 || r.physicalDocumentReceivedAt != null,
        isPaid: r.leaveType.isPaid,
        workInjury: r.injuryReport != null && r.injuryReport.status !== "NOT_WORK",
        overlapping: colleagues.length,
        belowMinimumStaffing: staffing.belowMinimum,
        noticeDays: dayNumber(r.startDate) - dayNumber(r.submittedAt ?? r.createdAt),
      },
      label: `${leaveRequestTypeName(r)} ${r.requestNumber ?? "request"}`,
      ...(r.leaveType.eventVersions.length ? { othersLabel: `Leave ${r.requestNumber ?? "request"}` } : {}),
      detail: `${formatDisplayDate(r.startDate)} to ${formatDisplayDate(r.endDate)} (${days} ${days === 1 ? "day" : "days"})`,
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
      employeeUserId: r.employee.user?.id ?? null,
      actionUrl: `/people/leave/${r.id}`,
      moduleKey: "hr",
      open: OPEN.includes(r.status),
    };
  },

  async measure(tx, id, tests) {
    const wanted = tests.filter((t) => t.field === "takenDays");
    if (!wanted.length) return {};
    const r = await tx.leaveRequest.findUniqueOrThrow({ where: { id }, select: { employeeId: true, leaveTypeId: true, startDate: true, endDate: true, leaveBalance: { select: { cycleStart: true, cycleEnd: true } } } });
    const out: Record<string, number> = {};
    for (const test of new Map(wanted.map((t) => [factKey(t), t])).values()) out[factKey(test)] = await daysTaken(tx, r, test.months ?? null);
    return out;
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
