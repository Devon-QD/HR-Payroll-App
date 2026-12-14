"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { askForLeaveChange, changeWorkflow } from "@/src/modules/governance/services/leave-change";
import { afterLeaveChange } from "@/src/modules/governance/services/leave-entry";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { leaveDutyState } from "@/src/modules/hr/services/duty-sign-offs";

export type ConfirmReturnToDutyState = {
  status: "idle" | "error" | "success";
  message: string;
};

const FINAL_STATUSES = new Set(["APPROVED", "RECEIVED"]);

export async function confirmReturnToDuty(
  _previous: ConfirmReturnToDutyState,
  formData: FormData,
): Promise<ConfirmReturnToDutyState> {
  const leaveRequestId = String(formData.get("leaveRequestId") ?? "").trim();
  if (!leaveRequestId) {
    return { status: "error", message: "The leave request is missing." };
  }

  let user;
  try {
    user = await requireCurrentUser();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "Sign in to confirm return.",
    };
  }

  const request = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      requestNumber: true,
      status: true,
      returnToDutyRequired: true,
      returnConfirmedAt: true,
      leaveType: { select: { category: true } },
    },
  });

  if (!request) {
    return { status: "error", message: "That leave request no longer exists." };
  }

  const capabilities = await getUserCapabilities();
  const canManage = capabilities?.can("leave.manage") ?? false;
  const isOwner = request.employeeId === user.employeeId;

  if (!isOwner && !canManage) {
    return {
      status: "error",
      message: "Only the employee or HR can confirm return to duty.",
    };
  }

  if (!request.returnToDutyRequired) {
    return {
      status: "error",
      message: "This leave category does not require a return confirmation.",
    };
  }

  if (!FINAL_STATUSES.has(request.status)) {
    return {
      status: "error",
      message: "Confirm return after the leave has been finalised.",
    };
  }

  if (request.returnConfirmedAt) {
    return { status: "success", message: "Return to duty is already confirmed." };
  }

  if ((await leaveDutyState(request.organizationId, request.id)).replaces) {
    return { status: "error", message: "This return is confirmed on the resumption of duty form, once the leave has ended." };
  }

  const metadata = await getAuditRequestMetadata(formData);

  // Where the organisation set a workflow for returning, it decides.
  const workflow = await changeWorkflow({
    organizationId: request.organizationId,
    employeeId: request.employeeId,
    category: request.leaveType.category,
    kind: "RETURN",
  });
  if (workflow) {
    const asked = await askForLeaveChange(
      { userId: user.id, organizationId: request.organizationId, audit: metadata },
      { leaveRequestId: request.id, kind: "RETURN", workflow, reason: null },
    );
    revalidatePath(`/people/leave/${request.id}`);
    revalidatePath("/people/leave");
    return { status: asked.ok ? "success" : "error", message: asked.message };
  }

  const confirmedAt = new Date();

  await prisma.$transaction(async (transaction) => {
    const updated = await transaction.leaveRequest.updateMany({
      where: { id: request.id, returnConfirmedAt: null },
      data: {
        returnConfirmedAt: confirmedAt,
        returnConfirmedByUserId: user.id,
      },
    });

    if (updated.count !== 1) {
      return;
    }

    await recordAuditEvent(transaction, {
      userId: user.id,
      organizationId: request.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "LeaveRequest",
      entityId: request.id,
      description: `Confirmed return to duty${request.requestNumber ? ` for ${request.requestNumber}` : ""}.`,
      newValues: {
        returnConfirmedAt: confirmedAt.toISOString(),
        returnConfirmedByUserId: user.id,
      },
      ...metadata,
    });
  });

  await afterLeaveChange({ organizationId: request.organizationId, leaveRequestId: request.id, actorUserId: user.id, awayChanged: true });

  revalidatePath(`/people/leave/${request.id}`);
  revalidatePath("/people/leave");

  return { status: "success", message: "Return to duty confirmed." };
}
