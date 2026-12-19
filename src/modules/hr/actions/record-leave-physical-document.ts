"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { governedLeaveAccess } from "@/src/modules/governance/data/my-tasks";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import {
  assertLeaveRequestSameOrganization,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";

export type RecordLeavePhysicalDocumentState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

/**
 * HR / assigned approver records that a physical supporting document was
 * presented for this leave period (upload alternative).
 */
export async function recordLeavePhysicalDocument(
  _previousState: RecordLeavePhysicalDocumentState,
  formData: FormData,
): Promise<RecordLeavePhysicalDocumentState> {
  let user;

  try {
    user = await requireCurrentUser();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "You must be signed in.",
    };
  }

  const leaveRequestId = textValue(formData, "leaveRequestId");
  if (!leaveRequestId) {
    return { status: "error", message: "Something went wrong opening this leave request. Refresh the page and try again." };
  }

  const note = nullableText(formData, "physicalDocumentNote");

  const request = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      requestNumber: true,
      physicalDocumentReceivedAt: true,
      leaveType: {
        select: {
          name: true,
          code: true,
        },
      },
      approvalSteps: {
        select: {
          approverUserId: true,
          status: true,
        },
      },
      acknowledgements: {
        select: {
          acknowledgerUserId: true,
          status: true,
        },
      },
      _count: {
        select: {
          attachments: true,
        },
      },
    },
  });

  if (!request) {
    return { status: "error", message: "We couldn't find this leave request. It may have been deleted — refresh the page." };
  }

  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    resolveActorOrganizationId(user),
  );
  if (!organizationAccess.ok) {
    return { status: "error", message: organizationAccess.message };
  }

  const capabilities = await getUserCapabilities();
  const canManageLeave = capabilities?.can("leave.manage") ?? false;
  const isAssignedApprover = request.approvalSteps.some(
    (step) => step.approverUserId === user.id,
  );
  const isAssignedAcknowledger = request.acknowledgements.some(
    (item) => item.acknowledgerUserId === user.id,
  );

  const governed = await governedLeaveAccess(
    { userId: user.id, organizationId: request.organizationId, permissions: capabilities?.permissions ?? [] },
    request.id,
  );

  if (!canManageLeave && !isAssignedApprover && !isAssignedAcknowledger && !governed.documents) {
    return {
      status: "error",
      message:
        "Only HR leave managers or assigned approvers can record a physical document.",
    };
  }

  if (request.physicalDocumentReceivedAt) {
    return {
      status: "success",
      message: "Physical supporting document was already recorded.",
    };
  }

  const metadata = await getAuditRequestMetadata();
  const actorLabel = `${user.firstName} ${user.lastName}`.trim();
  const suffix = leaveRequestAuditSuffix(request.requestNumber);

  await prisma.$transaction(async (transaction) => {
    await transaction.leaveRequest.update({
      where: { id: request.id },
      data: {
        physicalDocumentReceivedAt: new Date(),
        physicalDocumentReceivedByUserId: user.id,
        physicalDocumentNote: note,
      },
    });

    await transaction.auditEvent.create({
      data: {
        userId: user.id,
        organizationId: request.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "LeaveRequest",
        entityId: request.id,
        description: `Recorded physical supporting document for leave request${suffix} by ${actorLabel}.`,
        newValues: {
          physicalDocumentReceived: true,
          physicalDocumentNote: note,
          hadDigitalAttachment: request._count.attachments > 0,
          leaveTypeCode: request.leaveType.code,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidatePath(`/people/leave/${request.id}`);
  revalidatePath("/people/leave");
  revalidatePath("/me/leave");

  return {
    status: "success",
    message: "Physical supporting document recorded.",
  };
}
