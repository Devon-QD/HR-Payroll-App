/**
 * Requisitions on the approval engine. The engine decides; this records the
 * outcome, and keeps the signed steps on the reference for its documents.
 * Kept apart from the requisition service so the engine can load it.
 */
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { recordOf } from "@/src/modules/governance/lib/rounds";
import type { Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";

export const REQUISITION = "RegistryRequisition";
export const REQUISITION_REQUEST_TYPE = "registry.requisition";

export async function logRequisition(tx: Tx, organizationId: string, userId: string | null, meta: Partial<AuditRequestMetadata>, recordId: string, kind: string, action: string, message: string, reason?: string | null) {
  await tx.registryRecordActivity.create({ data: { organizationId, recordId, kind, message, reason: reason ?? null, userId } });
  await recordAuditEvent(tx, { ...meta, userId, organizationId, moduleKey: "registry", action, entityType: REQUISITION, entityId: recordId, description: message });
}

const find = (tx: Pick<Tx, "registryRequisition">, id: string) =>
  tx.registryRequisition.findUnique({ where: { recordId: recordOf(id) }, include: { record: { select: { referenceNumber: true, subject: true, deletedAt: true } } } });

export const requisitionSubject: WorkflowSubject = {
  subjectType: REQUISITION,
  manageCapability: "registry.manage",
  tellsManagers: true,

  async load(tx, id) {
    const r = await find(tx, id);
    if (!r?.requesterEmployeeId) return null;
    const employee = await tx.employee.findUnique({ where: { id: r.requesterEmployeeId }, select: { firstName: true, lastName: true } });
    if (!employee) return null;
    return {
      organizationId: r.organizationId, requestType: REQUISITION_REQUEST_TYPE, subjectEmployeeId: r.requesterEmployeeId, positionId: null, days: null, amount: Number(r.totalAmount), facts: {},
      label: `Requisition ${r.record.referenceNumber ?? "Draft"}`,
      detail: `"${r.record.subject}", ${r.currency} ${r.totalAmount.toFixed(2)}`,
      employeeName: `${employee.firstName} ${employee.lastName}`, employeeUserId: r.requesterUserId,
      actionUrl: `/registry/approvals/${r.recordId}`, moduleKey: "registry", open: r.status === "SUBMITTED" && !r.record.deletedAt,
    };
  },

  /** The approved amounts that cover this requisition, when they are set to block. */
  async beforeFinal(tx, id, info) {
    const { ceilingBreaches, ceilingPolicy } = await import("@/src/modules/registry/services/registry-finance");
    const breaches = await ceilingBreaches(tx, info.organizationId, recordOf(id));
    return breaches.length && (await ceilingPolicy(tx, info.organizationId)) === "BLOCK" ? `It cannot be approved: ${breaches.join(" ")}` : null;
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const r = await find(tx, id);
    if (!r) throw new Error("This requisition no longer exists.");
    const approved = outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED";
    const status = approved ? "APPROVED" : outcome, ref = r.record.referenceNumber ?? "Draft";
    const done = await tx.registryRequisition.updateMany({ where: { recordId: r.recordId, status: "SUBMITTED" }, data: { status, decidedAt: status === "RETURNED" ? null : now } });
    if (done.count !== 1) throw new Error("This requisition is no longer waiting.");
    const word = approved ? "fully approved" : status === "RETURNED" ? "returned for changes" : status.toLowerCase();
    await logRequisition(tx, r.organizationId, actorUserId, {}, r.recordId, `REQUISITION_${status}`, approved ? "APPROVE_REQUISITION" : status === "RETURNED" ? "RETURN_REQUISITION" : status === "REJECTED" ? "REJECT_REQUISITION" : "CANCEL_REQUISITION", `${ref}: ${word}`, comment);
    const what = `"${r.record.subject}" (${r.currency} ${r.totalAmount.toFixed(2)})`;
    if (approved) return { title: `Requisition approved: ${ref}`, message: `${what} has been fully approved.`, severity: "SUCCESS" };
    return { title: `Requisition ${word}: ${ref}`, message: comment ? `${what}. ${comment}` : what, severity: status === "CANCELLED" ? "INFORMATION" : "WARNING" };
  },

  /** Signed approvals only. Who has it now is read from the engine. */
  async project(tx, id, tasks) {
    const recordId = recordOf(id), r = await tx.registryRequisition.findUniqueOrThrow({ where: { recordId }, select: { organizationId: true, round: true } });
    for (const t of tasks) {
      const status = t.status === "COMPLETED" && t.action === "APPROVE" ? "APPROVED" : t.status === "REJECTED" || t.status === "RETURNED" ? t.status : null;
      if (!status || !t.decidedByUserId) continue;
      const data = { label: (t.label ?? "Approval").slice(0, 80), assigneeUserId: t.assigneeUserId, capabilityCode: t.capabilityCode, routeSource: "POLICY", status, activatedAt: t.activatedAt, decidedAt: t.decidedAt, decidedByUserId: t.decidedByUserId, comment: t.decisionComment };
      await tx.registryApprovalStep.upsert({ where: { recordId_round_sequence: { recordId, round: r.round, sequence: t.sequence } }, create: { organizationId: r.organizationId, recordId, round: r.round, sequence: t.sequence, ...data }, update: data });
    }
  },
};
