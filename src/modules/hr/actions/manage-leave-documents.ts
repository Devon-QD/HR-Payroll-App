"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { governedLeaveAccess } from "@/src/modules/governance/data/my-tasks";
import {
  canAddLeaveDocument,
  DOCUMENT_WAIVER_REASON_MAX,
  DOCUMENT_WAIVER_REASON_MIN,
  leaveDocumentStatus,
  leaveDocumentWaivable,
} from "@/src/modules/hr/lib/leave-document-rules";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import { isActorOwnLeaveRequest } from "@/src/modules/hr/lib/leave-request-organization";
import { storeLeaveAttachmentFile } from "@/src/modules/hr/lib/store-leave-attachment";

export type LeaveDocumentFormState = { status: "idle" | "error" | "success"; message: string };

async function loadForDocuments(leaveRequestId: string) {
  const user = await requireCurrentUser();
  const request = await prisma.leaveRequest.findFirst({
    where: { id: leaveRequestId, organizationId: user.organizationId },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      requestNumber: true,
      status: true,
      requestedQuantity: true,
      evaluation: true,
      physicalDocumentReceivedAt: true,
      documentWaivedAt: true,
      leaveType: { select: { name: true, requiresDocument: true, documentRequiredAfter: true } },
      employee: { select: { id: true, employeeNumber: true, firstName: true, lastName: true } },
      approvalSteps: { select: { approverUserId: true } },
      acknowledgements: { select: { acknowledgerUserId: true } },
      _count: { select: { attachments: true } },
    },
  });
  if (!request) return { user, request: null, capabilities: null, onRoute: false };
  const capabilities = await getUserCapabilities();
  const governed = await governedLeaveAccess(
    { userId: user.id, organizationId: request.organizationId, permissions: capabilities?.permissions ?? [] },
    request.id,
  );
  const onRoute =
    governed.documents ||
    request.approvalSteps.some((step) => step.approverUserId === user.id) ||
    request.acknowledgements.some((item) => item.acknowledgerUserId === user.id);
  return { user, request, capabilities, onRoute };
}

function revalidate(id: string) {
  revalidatePath(`/people/leave/${id}`);
  revalidatePath("/people/leave");
  revalidatePath("/me/leave");
}

/** Adds a supporting document to a request already sent (or approved / recorded). */
export async function addLeaveDocument(_previous: LeaveDocumentFormState, formData: FormData): Promise<LeaveDocumentFormState> {
  const leaveRequestId = String(formData.get("leaveRequestId") ?? "");
  const file = formData.get("attachment");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose the file to add." };
  const { user, request, capabilities, onRoute } = await loadForDocuments(leaveRequestId);
  if (!request) return { status: "error", message: "We couldn't find this leave request. It may have been deleted — refresh the page." };
  const isOwner = request.employeeId === user.employeeId;
  if (!canAddLeaveDocument({ status: request.status, isOwner, canManageLeave: capabilities?.can("leave.manage") ?? false, isOnRoute: onRoute })) {
    return { status: "error", message: "Documents can only be added by the person, HR or someone on the approval route, while the leave is waiting, approved or recorded." };
  }
  let stored;
  try {
    stored = await storeLeaveAttachmentFile({ employee: request.employee, leaveRequestId: request.id, file });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The file could not be saved." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const attachment = await tx.leaveAttachment.create({
      data: { leaveRequestId: request.id, fileName: stored.fileName, storageKey: stored.storageKey, mimeType: stored.mimeType, fileSize: stored.fileSize, uploadedByUserId: user.id },
      select: { id: true },
    });
    await tx.auditEvent.create({
      data: {
        userId: user.id,
        organizationId: request.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "LeaveRequest",
        entityId: request.id,
        description: `Added a supporting document to leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
        newValues: { attachmentId: attachment.id, fileName: stored.fileName },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });
  revalidate(request.id);
  return { status: "success", message: "Document added." };
}

/** HR waives a missing document on one request, with a reason (leave type must allow it). */
export async function waiveLeaveDocument(_previous: LeaveDocumentFormState, formData: FormData): Promise<LeaveDocumentFormState> {
  const leaveRequestId = String(formData.get("leaveRequestId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < DOCUMENT_WAIVER_REASON_MIN) {
    return { status: "error", message: `Give the reason for waiving the document (at least ${DOCUMENT_WAIVER_REASON_MIN} characters).` };
  }
  if (reason.length > DOCUMENT_WAIVER_REASON_MAX) return { status: "error", message: `Keep the reason under ${DOCUMENT_WAIVER_REASON_MAX} characters.` };
  const { user, request, capabilities } = await loadForDocuments(leaveRequestId);
  if (!request) return { status: "error", message: "We couldn't find this leave request. It may have been deleted — refresh the page." };
  if (!(capabilities?.can("leave.manage") ?? false)) return { status: "error", message: "Only HR (leave.manage) can waive a document." };
  if (isActorOwnLeaveRequest(user.employeeId, request.employeeId)) return { status: "error", message: "Somebody else has to waive a document on your own leave." };
  const documents = leaveDocumentStatus({
    evaluation: request.evaluation,
    legacy: {
      requiresDocument: request.leaveType.requiresDocument,
      documentRequiredAfter: request.leaveType.documentRequiredAfter?.toString() ?? null,
      requestedQuantity: request.requestedQuantity.toString(),
    },
    attachmentCount: request._count.attachments,
    physicalDocumentReceived: request.physicalDocumentReceivedAt != null,
    waived: request.documentWaivedAt != null,
  });
  if (!leaveDocumentWaivable({ status: request.status, outstanding: documents.outstanding, allowsWaiver: documents.allowsWaiver })) {
    return {
      status: "error",
      message: documents.outstanding
        ? `${request.leaveType.name} doesn't allow a document to be waived. An administrator can allow it on the leave type.`
        : "No document is missing on this request.",
    };
  }
  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const saved = await prisma.$transaction(async (tx) => {
    const updated = await tx.leaveRequest.updateMany({
      where: { id: request.id, documentWaivedAt: null },
      data: { documentWaivedAt: now, documentWaivedByUserId: user.id, documentWaiverReason: reason },
    });
    if (updated.count !== 1) return false;
    await tx.auditEvent.create({
      data: {
        userId: user.id,
        organizationId: request.organizationId,
        moduleKey: "hr",
        action: "OVERRIDE",
        entityType: "LeaveRequest",
        entityId: request.id,
        description: `Waived the supporting document for leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
        newValues: { documentWaived: true, reason, documentKinds: documents.documentKinds, rules: documents.reasons },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
    return true;
  });
  if (!saved) return { status: "success", message: "The document was already waived." };
  revalidate(request.id);
  return { status: "success", message: "Document waived. The reason is on the request and in the audit log." };
}
