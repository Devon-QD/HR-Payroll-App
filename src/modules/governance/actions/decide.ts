"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { assignByHand, decideTask } from "@/src/modules/governance/services/engine";
import { ABSENCE_NOTICE } from "@/src/modules/governance/services/absence-notice-subject";
import { LEAVE_CHANGE } from "@/src/modules/governance/services/leave-change-subject";
import { INVENTORY_REQUEST } from "@/src/modules/inventory/services/request-subject";
import { reserveForRequest } from "@/src/modules/inventory/services/requests";
import { afterLeaveChange } from "@/src/modules/governance/services/leave-entry";
import { workflowSubject } from "@/src/modules/governance/services/subjects";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { prisma } from "@/lib/prisma";

export type DecisionState = { status: "idle" | "success" | "error"; message: string };
const text = (f: FormData, k: string) => (typeof f.get(k) === "string" ? (f.get(k) as string).trim() : "");

async function subjectOf(taskId: string, organizationId: string): Promise<{ noticeId: string } | { leaveRequestId: string } | { stockRequestId: string } | { path: string } | null> {
  const row = await prisma.workflowTask.findFirst({ where: { id: taskId, instance: { organizationId } }, select: { instance: { select: { subjectType: true, subjectId: true } } } });
  if (!row) return null;
  if (row.instance.subjectType === ABSENCE_NOTICE) return { noticeId: row.instance.subjectId };
  if (row.instance.subjectType === INVENTORY_REQUEST) return { stockRequestId: row.instance.subjectId };
  if (row.instance.subjectType === "LeaveRequest") return { leaveRequestId: row.instance.subjectId };
  if (row.instance.subjectType !== LEAVE_CHANGE) {
    const info = await workflowSubject(row.instance.subjectType).load(prisma, row.instance.subjectId);
    return info ? { path: info.actionUrl } : null;
  }
  return prisma.leaveChangeRequest.findUnique({ where: { id: row.instance.subjectId }, select: { leaveRequestId: true } });
}

/** The request's own page and the lists it is on. */
function refreshPath(path: string) {
  revalidatePath(path);
  if (path.startsWith("/expenses/")) for (const p of ["/me/expenses", "/payroll/expenses"]) revalidatePath(p);
  if (path.startsWith("/registry/")) revalidatePath("/registry", "layout");
}

function refreshNotice(id: string) {
  revalidatePath(`/people/leave/absences/${id}`);
  revalidatePath("/people/leave/absences");
}

/** Sign, reject or return the task. The engine checks the right to act again. */
export async function decideGovernedTask(_previous: DecisionState, form: FormData): Promise<DecisionState> {
  const user = await assertSession().catch(() => null);
  if (!user) return { status: "error", message: "Sign in again to continue." };
  const decision = text(form, "decision");
  if (decision !== "COMPLETE" && decision !== "REJECT" && decision !== "RETURN" && decision !== "SEND_BACK") return { status: "error", message: "Choose what to do." };
  const taskId = text(form, "taskId");
  const result = await decideTask({ taskId, organizationId: user.organizationId, actorUserId: user.id, decision, toStageKey: text(form, "toStageKey") || null, comment: text(form, "comment").slice(0, 2000) || null, audit: await getAuditRequestMetadata(form) });
  if (!result.ok) return { status: "error", message: result.message };
  const row = await subjectOf(taskId, user.organizationId);
  if (row && "noticeId" in row) {
    await deliverSoon(user.organizationId);
    refreshNotice(row.noticeId);
  } else if (row && "stockRequestId" in row) {
    await deliverSoon(user.organizationId);
    // Approved: hold the stock now (a short shelf leaves it approved, waiting).
    if (result.outcome === "APPROVED" || result.outcome === "ACKNOWLEDGED" || result.outcome === "NOTIFIED") {
      await reserveForRequest({ organizationId: user.organizationId, userId: user.id }, row.stockRequestId);
    }
    revalidatePath(`/assets/inventory/requests/${row.stockRequestId}`);
    revalidatePath("/assets", "layout");
    return { status: "success", message: result.message };
  } else if (row && "path" in row) {
    await deliverSoon(user.organizationId);
    refreshPath(row.path);
  } else if (row) {
    if (result.outcome) await afterLeaveChange({ organizationId: user.organizationId, leaveRequestId: row.leaveRequestId, actorUserId: user.id, awayChanged: result.outcome === "APPROVED" || result.outcome === "ACKNOWLEDGED" });
    revalidatePath(`/people/leave/${row.leaveRequestId}`);
    revalidatePath("/people/leave");
  }
  revalidatePath("/people/leave/approvals");
  return { status: "success", message: result.message };
}

/** Whoever manages this kind of request names the officer, with a reason. */
export async function assignGovernedTask(_previous: DecisionState, form: FormData): Promise<DecisionState> {
  const user = await assertSession().catch(() => null);
  if (!user) return { status: "error", message: "Sign in again to continue." };
  const taskId = text(form, "taskId");
  const task = await prisma.workflowTask.findFirst({ where: { id: taskId, instance: { organizationId: user.organizationId, engineVersion: 2 } }, select: { instance: { select: { subjectType: true } } } });
  if (!task) return { status: "error", message: "This is no longer waiting for an officer." };
  // Each kind of request has its own managers.
  const gate = await requireActor(workflowSubject(task.instance.subjectType).manageCapability);
  if (!gate.ok) return { status: "error", message: gate.message };
  const result = await assignByHand({ taskId, organizationId: user.organizationId, toUserId: text(form, "toUserId"), actorUserId: user.id, reason: text(form, "reason") });
  const row = await subjectOf(taskId, user.organizationId);
  if (row && "noticeId" in row) refreshNotice(row.noticeId);
  else if (row && "stockRequestId" in row) revalidatePath(`/assets/inventory/requests/${row.stockRequestId}`);
  else if (row && "path" in row) refreshPath(row.path);
  else if (row) revalidatePath(`/people/leave/${row.leaveRequestId}`);
  revalidatePath("/people/leave/approvals");
  revalidatePath("/governance/exceptions");
  return { status: result.ok ? "success" : "error", message: result.message };
}
