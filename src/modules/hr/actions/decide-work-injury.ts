"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type WorkInjuryState = { status: "idle" | "error" | "success"; message: string };

const STATUSES = ["REPORTED", "CONFIRMED", "NOT_WORK"] as const;

/** HR's answer on a possible work injury. It changes no leave, pay or balance. */
export async function decideWorkInjury(_previous: WorkInjuryState, formData: FormData): Promise<WorkInjuryState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const leaveRequestId = String(formData.get("leaveRequestId") ?? "");
  const status = STATUSES.find((value) => value === formData.get("status"));
  const note = String(formData.get("note") ?? "").trim();
  if (!organizationId || !status) return { status: "error", message: "Choose what HR decided." };
  if (status !== "REPORTED" && note.length < 5) return { status: "error", message: "Say what this was based on, in at least 5 characters." };
  if (note.length > 1000) return { status: "error", message: "Keep the note under 1000 characters." };
  const metadata = await getAuditRequestMetadata(formData);
  const result = await prisma.$transaction(async (tx): Promise<WorkInjuryState> => {
    const row = await tx.leaveInjuryReport.findFirst({ where: { leaveRequestId, leaveRequest: { organizationId } }, select: { id: true, status: true, leaveRequest: { select: { requestNumber: true, employee: { select: { user: { select: { id: true } } } } } } } });
    if (!row) return { status: "error", message: "We couldn't find this report. Refresh the page." };
    if (row.leaveRequest.employee.user?.id === actor.actor.userId) return { status: "error", message: "You can't decide on your own report. Ask someone else who manages leave." };
    const open = status === "REPORTED";
    await tx.leaveInjuryReport.update({ where: { id: row.id }, data: { status, decidedByUserId: open ? null : actor.actor.userId, decidedAt: open ? null : new Date(), decisionNote: open ? null : note } });
    // The note stays out of the audit trail: more people can read that.
    await recordAuditEvent(tx, { userId: actor.actor.userId, organizationId, moduleKey: "hr", action: "UPDATE", entityType: "LeaveInjuryReport", entityId: row.id, description: `Reviewed a private report on leave ${row.leaveRequest.requestNumber ?? "request"}.`, oldValues: { status: row.status }, newValues: { status }, ...metadata });
    return { status: "success", message: open ? "Opened again." : "Saved." };
  });
  if (result.status === "success") {
    revalidatePath(`/people/leave/${leaveRequestId}`);
    revalidatePath("/people/leave/sick-cases");
  }
  return result;
}
