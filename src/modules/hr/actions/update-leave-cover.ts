"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { governedLeaveAccess } from "@/src/modules/governance/data/my-tasks";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { resolveLeaveCover } from "@/src/modules/hr/data/leave-cover";
import { canChangeLeaveCover } from "@/src/modules/hr/lib/leave-cover-rules";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import {
  assertLeaveRequestSameOrganization,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";

export type UpdateLeaveCoverState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Name, change or clear the colleague covering a leave request. Allowed for
 * the person on leave, HR (leave.manage) and anyone on the request's route,
 * until the leave ends or the request is closed. Audited.
 */
export async function updateLeaveCover(
  _previousState: UpdateLeaveCoverState,
  formData: FormData,
): Promise<UpdateLeaveCoverState> {
  let user;
  try {
    user = await requireCurrentUser();
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "You must be signed in.",
    };
  }

  const leaveRequestId = textValue(formData, "leaveRequestId");
  if (!leaveRequestId) {
    return { status: "error", message: "Something went wrong opening this leave request. Refresh the page and try again." };
  }
  const chosen = textValue(formData, "coverEmployeeId") || null;

  const request = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      requestNumber: true,
      status: true,
      endDate: true,
      coverEmployeeId: true,
      approvalSteps: { select: { approverUserId: true } },
      acknowledgements: { select: { acknowledgerUserId: true } },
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
  const governed = await governedLeaveAccess(
    { userId: user.id, organizationId: request.organizationId, permissions: capabilities?.permissions ?? [] },
    request.id,
  );
  const allowed = canChangeLeaveCover({
    status: request.status,
    endDate: request.endDate.toISOString().slice(0, 10),
    today: todayIsoDate(),
    isOwner: request.employeeId === user.employeeId,
    canManageLeave: capabilities?.can("leave.manage") ?? false,
    isOnRoute:
      governed.request ||
      request.approvalSteps.some((step) => step.approverUserId === user.id) ||
      request.acknowledgements.some((item) => item.acknowledgerUserId === user.id),
  });
  if (!allowed) {
    return {
      status: "error",
      message:
        "Only the person on leave, HR or an approver of this request can change who covers, and only until the leave ends.",
    };
  }

  const cover = await resolveLeaveCover({
    organizationId: request.organizationId,
    employeeId: request.employeeId,
    coverEmployeeId: chosen,
  });
  if (!cover.ok) {
    return { status: "error", message: cover.message };
  }

  if (cover.coverEmployeeId === request.coverEmployeeId) {
    return { status: "success", message: "No change to who covers." };
  }

  const coverName = cover.coverEmployeeId
    ? await prisma.employee
        .findUnique({
          where: { id: cover.coverEmployeeId },
          select: { firstName: true, lastName: true },
        })
        .then((e) => (e ? `${e.firstName} ${e.lastName}`.trim() : null))
    : null;

  const metadata = await getAuditRequestMetadata();
  const actorLabel = `${user.firstName} ${user.lastName}`.trim();
  const suffix = leaveRequestAuditSuffix(request.requestNumber);

  await prisma.$transaction(async (transaction) => {
    await transaction.leaveRequest.update({
      where: { id: request.id },
      data: { coverEmployeeId: cover.coverEmployeeId },
    });
    await transaction.auditEvent.create({
      data: {
        userId: user.id,
        organizationId: request.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "LeaveRequest",
        entityId: request.id,
        description: coverName
          ? `Set ${coverName} to cover leave request${suffix} (by ${actorLabel}).`
          : `Cleared who covers leave request${suffix} (by ${actorLabel}).`,
        oldValues: { coverEmployeeId: request.coverEmployeeId },
        newValues: { coverEmployeeId: cover.coverEmployeeId },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidatePath(`/people/leave/${request.id}`);
  revalidatePath("/people/leave/calendar");
  revalidatePath("/people/leave");
  revalidatePath("/me/leave");

  return {
    status: "success",
    message: coverName ? `${coverName} now covers this leave.` : "Cover cleared.",
  };
}
