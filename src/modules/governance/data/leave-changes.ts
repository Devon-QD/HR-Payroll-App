/** Changes asked for on one leave request, newest first. */
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getGovernedRequest, type GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { CHANGE_LABEL, LEAVE_CHANGE, type ChangeBefore, type ChangeKind } from "@/src/modules/governance/services/leave-change-subject";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";

export type LeaveChangeView = { id: string; kind: ChangeKind; title: string; status: string; reason: string | null; from: string; to: string; newFrom: string | null; newTo: string | null; newDays: number | null; askedAt: string; workflow: GovernedRequest | null };

export async function getLeaveChanges(viewer: { userId: string; organizationId: string; permissions: readonly string[] }, leaveRequestId: string, options: { mayChange: boolean; canReassign: boolean }) {
  const [rows, live, request] = await Promise.all([
    prisma.leaveChangeRequest.findMany({ where: { leaveRequestId, organizationId: viewer.organizationId }, orderBy: { createdAt: "desc" }, take: 20 }),
    isGovernanceLive(viewer.organizationId),
    prisma.leaveRequest.findFirst({ where: { id: leaveRequestId, organizationId: viewer.organizationId }, select: { status: true, startDate: true, endDate: true } }),
  ]);
  const changes: LeaveChangeView[] = [];
  for (const c of rows) {
    const before = c.before as ChangeBefore;
    changes.push({
      id: c.id, kind: c.kind as ChangeKind, title: CHANGE_LABEL[c.kind as ChangeKind], status: c.status, reason: c.reason, from: before.startDate, to: before.endDate,
      newFrom: c.newStartDate?.toISOString() ?? null, newTo: c.newEndDate?.toISOString() ?? null, newDays: c.newQuantity == null ? null : Number(c.newQuantity), askedAt: c.createdAt.toISOString(),
      // Only the waiting one needs its full route on the page.
      workflow: c.status === "PENDING" ? await getGovernedRequest(viewer, LEAVE_CHANGE, c.id, options.canReassign) : null,
    });
  }
  const pending = changes.find((c) => c.status === "PENDING") ?? null;
  const open = request && (request.status === "APPROVED" || request.status === "RECEIVED") && live && options.mayChange && !pending;
  const from = request?.startDate.toISOString().slice(0, 10) ?? "";
  return { pending, past: changes.filter((c) => c !== pending), mayWithdraw: Boolean(pending) && options.mayChange, changeDates: open ? { from, to: request.endDate.toISOString().slice(0, 10), started: from < todayIsoDate() } : null };
}
