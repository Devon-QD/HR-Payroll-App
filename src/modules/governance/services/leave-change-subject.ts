/**
 * Cancelling approved leave, changing its dates and confirming a return, each
 * on its own workflow. Nothing on the leave request moves until the outcome.
 * A change applies the days that were signed, not days worked out again later.
 */
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { balanceQuantity, daysHeld } from "@/src/modules/hr/services/leave-balance-quantity";
import { postedLinkedBalanceId } from "@/src/modules/hr/services/apply-vacation-slice-movement";
import { Prisma } from "@/generated/prisma/client";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { factKey } from "@/src/modules/governance/lib/graph";
import { dayNumber } from "@/src/modules/governance/lib/model";
import { leaveGate, staffingFor } from "@/src/modules/governance/services/leave-checks";
import type { Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";
import { daysTaken, leaveRuleFacts } from "@/src/modules/governance/services/leave-subject";
import { parseLeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import { applyLeaveDates } from "@/src/modules/hr/services/change-leave-dates";
import { settleLeaveBalance } from "@/src/modules/hr/services/settle-leave-balance";
import { leaveEventPastLimits } from "@/src/modules/hr/services/leave-event";
import { refuseLeaveClashInTransaction } from "@/src/modules/hr/services/leave-day-clash";

export const LEAVE_CHANGE = "LeaveChange";
export const CHANGE_KINDS = ["CANCEL", "DATES", "RETURN"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export const CHANGE_REQUEST_TYPE: Record<ChangeKind, string> = { CANCEL: "leave.cancellation", DATES: "leave.change", RETURN: "leave.return" };
export const CHANGE_LABEL: Record<ChangeKind, string> = { CANCEL: "Cancel approved leave", DATES: "Change of leave dates", RETURN: "Return to duty" };

export type ChangeBefore = { startDate: string; endDate: string; quantity: string; status: string };
export type ChangePlan = {
  requestType: string;
  leaveBalanceId: string | null;
  vacationSliceQuantity: string | null;
  vacationLeaveBalanceId: string | null;
  /** Days from another leave (missing on changes asked before v0.274.0 = none). */
  linkedLeaveTypeId?: string | null;
  ownBalanceQuantity?: string | null;
  days: { leaveDate: string; quantity: string; isWorkingDay: boolean; isPublicHoliday: boolean; portion?: "ORDINARY" | "EXTENDED" | null }[];
  /** Sick days past the balance for the new dates (missing before v0.226.0 = none). */
  extendedQuantity?: string | null;
  extendedFrom?: string | null;
  /** The leave rules check for the new dates (missing on changes asked before v0.222.0). */
  evaluation?: unknown;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const beforeOf = (r: { startDate: Date; endDate: Date; requestedQuantity: Prisma.Decimal; status: string }): ChangeBefore => ({ startDate: r.startDate.toISOString(), endDate: r.endDate.toISOString(), quantity: r.requestedQuantity.toString(), status: r.status });
const dates = (from: Date, to: Date) => `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`;

const find = (tx: Tx, id: string) =>
  tx.leaveChangeRequest.findUnique({
    where: { id },
    include: { leaveRequest: { include: { leaveType: { select: { name: true, category: true, isPaid: true, eventVersions: { where: { status: "ACTIVATED" }, select: { id: true }, take: 1 } } }, leaveBalance: { select: { id: true, availableBalance: true } }, employee: { select: { firstName: true, lastName: true, departmentId: true, user: { select: { id: true } } } }, _count: { select: { attachments: true } } } } },
  });

/** Another live request of the same person on these dates (under the person's leave-days lock). */
export async function overlapping(tx: Tx, employeeId: string, exceptId: string, from: Date, to: Date, self = false): Promise<string | null> {
  return refuseLeaveClashInTransaction(tx, { employeeId, exceptRequestId: exceptId, startDate: from, endDate: to, self });
}

export const leaveChangeSubject: WorkflowSubject = {
  subjectType: LEAVE_CHANGE,
  manageCapability: "leave.manage",
  tellsManagers: true,

  async load(tx, id) {
    const c = await find(tx, id);
    if (!c) return null;
    const r = c.leaveRequest;
    const kind = c.kind as ChangeKind;
    const from = c.newStartDate ?? r.startDate, to = c.newEndDate ?? r.endDate;
    const days = Number(c.newQuantity ?? r.requestedQuantity);
    const staffing = await staffingFor(tx, { departmentId: r.employee.departmentId, employeeId: r.employeeId, from, to });
    const count = `${days} ${days === 1 ? "day" : "days"}`;
    return {
      organizationId: c.organizationId,
      requestType: kind === "DATES" ? (c.plan as unknown as ChangePlan).requestType : CHANGE_REQUEST_TYPE[kind],
      subjectEmployeeId: r.employeeId,
      positionId: null,
      days,
      amount: null,
      facts: { leaveCategory: r.leaveType.category, leaveType: r.leaveTypeId, ...leaveRuleFacts(parseLeaveEvaluation((c.plan as ChangePlan | null)?.evaluation ?? r.evaluation), days), isPaid: r.leaveType.isPaid, hasDocument: r._count.attachments > 0 || r.physicalDocumentReceivedAt != null, belowMinimumStaffing: staffing.belowMinimum, noticeDays: dayNumber(from) - dayNumber(c.createdAt) },
      label: `${CHANGE_LABEL[kind]}, ${leaveRequestTypeName(r)} ${r.requestNumber ?? ""}`.trim(),
      ...(r.leaveType.eventVersions.length ? { othersLabel: `${CHANGE_LABEL[kind]}, Leave ${r.requestNumber ?? ""}`.trim() } : {}),
      detail: kind === "DATES" ? `from ${dates(new Date((c.before as ChangeBefore).startDate), new Date((c.before as ChangeBefore).endDate))} to ${dates(from, to)} (${count})` : `${dates(from, to)} (${count})`,
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
      employeeUserId: r.employee.user?.id ?? null,
      actionUrl: `/people/leave/${r.id}`,
      moduleKey: "hr",
      open: c.status === "PENDING",
    };
  },

  async measure(tx, id, tests) {
    const wanted = tests.filter((t) => t.field === "takenDays");
    const c = wanted.length ? await find(tx, id) : null;
    if (!c) return {};
    const r = c.leaveRequest;
    const year = r.leaveBalanceId ? await tx.employeeLeaveBalance.findUnique({ where: { id: (c.plan as ChangePlan | null)?.leaveBalanceId ?? r.leaveBalanceId }, select: { cycleStart: true, cycleEnd: true } }) : null;
    const asked = { employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, startDate: c.newStartDate ?? r.startDate, endDate: c.newEndDate ?? r.endDate, leaveBalance: year, instead: { requestId: r.id, days: Number(c.newQuantity ?? r.requestedQuantity) } };
    const out: Record<string, number> = {};
    for (const test of new Map(wanted.map((t) => [factKey(t), t])).values()) out[factKey(test)] = await daysTaken(tx, asked, test.months ?? null);
    return out;
  },

  async beforeFinal(tx, id) {
    const c = await find(tx, id);
    if (!c) return "This change no longer exists.";
    const r = c.leaveRequest, was = c.before as ChangeBefore;
    if (r.status !== was.status || iso(r.startDate) !== was.startDate.slice(0, 10) || iso(r.endDate) !== was.endDate.slice(0, 10)) return "The leave itself has changed since this was asked for. Return it, so it can be asked for again.";
    if (c.kind === "CANCEL" && c.requestedByUserId === r.employee.user?.id && iso(r.startDate) <= todayIsoDate()) return "This leave has already started, so cancelling would give back days already taken. Return it and ask for a change of dates instead.";
    if (c.kind !== "DATES") return null;
    const clash = await overlapping(tx, r.employeeId, r.id, c.newStartDate!, c.newEndDate!);
    if (clash) return clash;
    if (await leaveEventPastLimits(tx, r, { startDate: c.newStartDate!, endDate: c.newEndDate!, quantity: Number(c.newQuantity) })) return "These dates are now more than this event allows, because of other leave since. Return it, or ask HR to check it.";
    const plan = c.plan as unknown as ChangePlan;
    const balance = plan.leaveBalanceId ? await tx.employeeLeaveBalance.findUnique({ where: { id: plan.leaveBalanceId }, select: { availableBalance: true } }) : null;
    if (plan.leaveBalanceId && !balance) return "The leave balance for these dates no longer exists.";
    if (balance) {
      const free = balance.availableBalance.plus(plan.leaveBalanceId === r.leaveBalanceId ? balanceQuantity(r) : 0);
      const drawn = plan.ownBalanceQuantity ? new Prisma.Decimal(plan.ownBalanceQuantity) : plan.extendedQuantity ? c.newQuantity!.minus(plan.extendedQuantity) : c.newQuantity!;
      if (free.lt(drawn)) return `Only ${free.toString()} days are left for these dates.`;
    }
    if (plan.linkedLeaveTypeId && plan.vacationLeaveBalanceId && plan.vacationSliceQuantity) {
      const linked = await tx.employeeLeaveBalance.findUnique({ where: { id: plan.vacationLeaveBalanceId }, select: { availableBalance: true, leaveType: { select: { name: true } } } });
      if (!linked) return "The leave balance for these dates no longer exists.";
      const back = r.vacationSliceQuantity && r.linkedLeaveTypeId === plan.linkedLeaveTypeId && (await postedLinkedBalanceId(tx, r.id, r.linkedLeaveTypeId)) === plan.vacationLeaveBalanceId ? r.vacationSliceQuantity : 0;
      const free = linked.availableBalance.plus(back);
      if (free.lt(plan.vacationSliceQuantity)) return `Only ${free.toString()} days of ${linked.leaveType.name} are left for these dates.`;
    }
    return leaveGate(tx, r.id, { from: c.newStartDate!, to: c.newEndDate! });
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const c = await find(tx, id);
    if (!c) throw new Error("This change no longer exists.");
    const r = c.leaveRequest, kind = c.kind as ChangeKind;
    const agreed = outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED";
    const closed = await tx.leaveChangeRequest.updateMany({ where: { id, status: "PENDING" }, data: { status: agreed ? "APPLIED" : outcome, closedAt: now } });
    if (closed.count !== 1) throw new Error("This change is no longer open.");
    const because = comment ? ` Reason: ${comment}` : "";
    const what = `${leaveRequestTypeName(r)} request ${r.requestNumber ?? ""}`.trim();
    if (!agreed) {
      const verb = outcome === "REJECTED" ? "was not approved" : outcome === "RETURNED" ? "was sent back to you to correct" : "was withdrawn";
      return { title: `${CHANGE_LABEL[kind]}: ${outcome === "REJECTED" ? "not approved" : outcome === "RETURNED" ? "returned" : "withdrawn"}`, message: `Your request to ${kind === "CANCEL" ? "cancel" : kind === "DATES" ? "change the dates of" : "confirm your return from"} ${what} ${verb}. Your leave stays as it was.${because}`, severity: outcome === "CANCELLED" ? "INFORMATION" : "WARNING" };
    }
    const by = actorUserId ?? c.requestedByUserId;
    const was = c.before as ChangeBefore;
    const claim = async (data: Prisma.LeaveRequestUncheckedUpdateManyInput) => {
      const moved = await tx.leaveRequest.updateMany({ where: { id: r.id, status: was.status as typeof r.status, startDate: new Date(was.startDate), endDate: new Date(was.endDate), requestedQuantity: was.quantity }, data });
      if (moved.count !== 1) throw new Error("The leave changed since this was asked for.");
    };
    const audit = (action: string, description: string, newValues: Prisma.InputJsonValue) =>
      tx.auditEvent.create({ data: { userId: by, organizationId: r.organizationId, moduleKey: "hr", action, entityType: "LeaveRequest", entityId: r.id, description, oldValues: was, newValues } });

    if (kind === "RETURN") {
      await claim({ returnConfirmedAt: r.returnConfirmedAt ?? now, returnConfirmedByUserId: r.returnConfirmedByUserId ?? by });
      await audit("UPDATE", `Confirmed return to duty for ${what}.`, { changeId: id });
      return { title: "Return to duty confirmed", message: `Your return from ${what} is confirmed.`, severity: "SUCCESS" };
    }
    if (kind === "CANCEL") {
      await claim({ status: "CANCELLED", cancelledAt: now });
      await settleLeaveBalance(tx, r, { movement: "cancelTaken", actorUserId: by, now, because: "cancelled" });
      await audit("CANCEL", `Cancelled approved ${what} after approval.`, { changeId: id, status: "CANCELLED", comment: c.reason });
      return { title: "Leave cancelled", message: `${what} is cancelled and ${Number(daysHeld(r))} days are back in your balance.`, severity: "SUCCESS" };
    }
    const plan = c.plan as unknown as ChangePlan;
    const slice = plan.vacationSliceQuantity == null ? null : new Prisma.Decimal(plan.vacationSliceQuantity);
    if (r.status !== was.status || iso(r.startDate) !== was.startDate.slice(0, 10) || iso(r.endDate) !== was.endDate.slice(0, 10) || !r.requestedQuantity.equals(was.quantity)) throw new Error("The leave changed since this was asked for.");
    // The earlier dates stay in `before` and the audit.
    await applyLeaveDates(tx, r, {
      startDate: c.newStartDate!, endDate: c.newEndDate!, requestedQuantity: c.newQuantity!, extendedQuantity: plan.extendedQuantity ? new Prisma.Decimal(plan.extendedQuantity) : null, extendedFrom: plan.extendedFrom ? new Date(plan.extendedFrom) : null, leaveBalanceId: plan.leaveBalanceId, vacationSliceQuantity: slice, vacationLeaveBalanceId: plan.vacationLeaveBalanceId, linkedLeaveTypeId: plan.linkedLeaveTypeId ?? null, ownBalanceQuantity: plan.ownBalanceQuantity ? new Prisma.Decimal(plan.ownBalanceQuantity) : null,
      days: plan.days.map((d) => ({ leaveDate: new Date(d.leaveDate), quantity: new Prisma.Decimal(d.quantity), isWorkingDay: d.isWorkingDay, isPublicHoliday: d.isPublicHoliday, portion: d.portion ?? null })),
      evaluation: plan.evaluation ?? null,
    }, { actorUserId: by, now, because: "changed", clearReturn: true });
    await audit("UPDATE", `Changed the dates of ${what} after approval.`, { changeId: id, startDate: c.newStartDate!.toISOString(), endDate: c.newEndDate!.toISOString(), quantity: c.newQuantity!.toString() });
    return { title: "Leave dates changed", message: `${what} is now ${dates(c.newStartDate!, c.newEndDate!)}, ${Number(c.newQuantity)} days.`, severity: "SUCCESS" };
  },
};
