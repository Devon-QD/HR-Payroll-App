import { prisma } from "@/lib/prisma";
import { governedLeaveAccess } from "@/src/modules/governance/data/my-tasks";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { getStoredLeaveEvent } from "@/src/modules/hr/data/leave-event-access";
import { maySeeLeaveEvent } from "@/src/modules/hr/lib/leave-event";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

/**
 * Owner, assigned approver (supervisor), or leave.manage may access
 * leave request attachments. For leave given for an event the approver may
 * only when HR lets approvers see the details.
 */
export async function canAccessLeaveRequestAttachments(
  leaveRequestId: string,
): Promise<boolean> {
  const user = await getCurrentUser();

  if (!user?.isActive) {
    return false;
  }

  const request = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    select: {
      employeeId: true,
      createdByUserId: true,
      organizationId: true,
      leaveType: { select: { category: true } },
      approvalSteps: {
        select: {
          approverUserId: true,
        },
      },
    },
  });

  if (!request) {
    return false;
  }

  const capabilities = await getUserCapabilities();
  const canManageLeave = capabilities?.can("leave.manage") ?? false;

  const event = await getStoredLeaveEvent(leaveRequestId);
  if (
    event &&
    !maySeeLeaveEvent(
      { isOwner: request.employeeId === user.employeeId, isFiler: request.createdByUserId === user.id, canManageLeave, isOnRoute: true },
      event.approversSeeDetails,
    )
  ) {
    return false;
  }

  const isPrivate = request.employeeId === user.employeeId || request.createdByUserId === user.id || canManageLeave;
  if (!isPrivate && request.leaveType.category === "SICK" && !(await getLeaveRules(request.organizationId)).officersSeeSickDocuments) return false;

  return (
    canManageLeave ||
    request.employeeId === user.employeeId ||
    request.createdByUserId === user.id ||
    request.approvalSteps.some((step) => step.approverUserId === user.id) ||
    (await governedLeaveAccess(
      { userId: user.id, organizationId: user.organizationId, permissions: capabilities?.permissions ?? [] },
      leaveRequestId,
    )).documents
  );
}
