"use server";

import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import {
  LeaveAcknowledgementStatus,
  LeaveApprovalStatus,
  LeaveBalanceTransactionType,
  LeaveRequestStatus,
  NotificationSeverity,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { askForLeaveChange, changeWorkflow, withdrawPendingChange } from "@/src/modules/governance/services/leave-change";
import { afterLeaveChange, cancelLeaveWorkflow } from "@/src/modules/governance/services/leave-entry";
import {
  requireCurrentEmployeeUser,
  requireCurrentUser,
} from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  applyLeaveCancelTaken,
  applyLeaveRelease,
} from "@/src/modules/hr/lib/leave-balance-math";
import { leaveRequestAuditSuffix } from "@/src/modules/hr/lib/leave-request-audit-label";
import {
  assertLeaveRequestSameOrganization,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";
import { deleteLeaveAttachmentFile } from "@/src/modules/hr/lib/store-leave-attachment";
import {
  applyVacationSliceBalanceMovement,
  readPersistedVacationSliceQuantity,
} from "@/src/modules/hr/services/apply-vacation-slice-movement";

import { syncLeaveWorkflow } from "@/src/modules/workflow/services/leave-workflow-engine";
import { todayIsoDate } from "@/src/lib/today";

export type LeaveLifecycleFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

async function loadOwnedLeaveRequest(leaveRequestId: string) {
  const user = await requireCurrentEmployeeUser();

  const request = await prisma.leaveRequest.findUnique({
    where: {
      id: leaveRequestId,
    },
    include: {
      leaveType: {
        select: {
          name: true,
          code: true,
        },
      },
      approvalSteps: {
        orderBy: {
          stepNumber: "asc",
        },
        include: {
          approverUser: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!request) {
    return {
      ok: false as const,
      error: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    resolveActorOrganizationId(user),
  );

  if (!organizationAccess.ok) {
    return {
      ok: false as const,
      error: organizationAccess.message,
    };
  }

  if (request.employeeId !== user.employeeId) {
    return {
      ok: false as const,
      error: "Only the employee who owns this request can change it.",
    };
  }

  return {
    ok: true as const,
    user,
    request,
  };
}

/**
 * Cancelling approved leave: the employee who owns it, or HR
 * (`leave.manage`) for someone else's. HR never cancels their own leave
 * through the HR path.
 */
async function loadLeaveRequestForCancel(leaveRequestId: string) {
  const user = await requireCurrentUser();

  if (user.mustChangePassword) {
    throw new Error("You must change your password before continuing.");
  }

  const request = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    include: {
      leaveType: { select: { name: true, code: true, category: true } },
      employee: {
        select: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
      approvalSteps: {
        orderBy: { stepNumber: "asc" },
        include: {
          approverUser: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!request) {
    return {
      ok: false as const,
      error: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    resolveActorOrganizationId(user),
  );

  if (!organizationAccess.ok) {
    return { ok: false as const, error: organizationAccess.message };
  }

  const isOwner = Boolean(user.employeeId) && request.employeeId === user.employeeId;

  if (isOwner) {
    return { ok: true as const, user, request, byHr: false };
  }

  const hr = await requireActor("leave.manage");

  if (!hr.ok) {
    return {
      ok: false as const,
      error: "Only the employee who owns this request, or HR, can cancel it.",
    };
  }

  return { ok: true as const, user, request, byHr: true };
}

async function notifyApprovers({
  requestId,
  requestNumber,
  leaveTypeName,
  title,
  message,
  severity,
  recipients,
}: {
  requestId: string;
  requestNumber: string | null;
  leaveTypeName: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  recipients: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    isActive: boolean;
  }[];
}) {
  const uniqueRecipients = [
    ...new Map(
      recipients
        .filter((recipient) => recipient.isActive)
        .map((recipient) => [recipient.id, recipient]),
    ).values(),
  ];

  if (uniqueRecipients.length === 0) {
    return;
  }

  await createSystemNotification({
    title,
    message,
    severity,
    moduleKey: "hr",
    actionUrl: `/people/leave/${requestId}`,
    relatedType: "LeaveRequest",
    relatedId: requestId,
    recipients: uniqueRecipients.map((recipient) => ({
      userId: recipient.id,
      email: recipient.email,
      name: `${recipient.firstName} ${recipient.lastName}`,
      sendEmail: Boolean(recipient.email),
    })),
    email: {
      subject: `${title} · ${requestNumber ?? leaveTypeName}`,
      actionLabel: "View leave request",
    },
  });
}

export async function withdrawLeaveRequest(
  _previousState: LeaveLifecycleFormState,
  formData: FormData,
): Promise<LeaveLifecycleFormState> {
  const leaveRequestId = textValue(formData, "leaveRequestId");
  const comment = nullableText(formData, "comment");

  if (!leaveRequestId) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  let loaded;

  try {
    loaded = await loadOwnedLeaveRequest(leaveRequestId);
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "An active employee-linked user is required.",
    };
  }

  if (!loaded.ok) {
    return {
      status: "error",
      message: loaded.error,
    };
  }

  const { user, request } = loaded;

  if (
    request.status !== LeaveRequestStatus.SUBMITTED &&
    request.status !== LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT &&
    request.status !== LeaveRequestStatus.PENDING_APPROVAL &&
    request.status !== LeaveRequestStatus.MANAGER_APPROVED
  ) {
    return {
      status: "error",
      message: "This request has already been decided, so it can't be withdrawn. Refresh the page to see its status. If it was approved, you can cancel it instead.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const quantity = balanceQuantity(request).toString();

  try {
    let governed = false;
    await prisma.$transaction(async (transaction) => {
      const requestResult = await transaction.leaveRequest.updateMany({
        where: {
          id: request.id,
          status: {
            in: [
              LeaveRequestStatus.SUBMITTED,
              LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
              LeaveRequestStatus.PENDING_APPROVAL,
              LeaveRequestStatus.MANAGER_APPROVED,
            ],
          },
        },
        data: {
          status: LeaveRequestStatus.WITHDRAWN,
          withdrawnAt: now,
          finalDecisionComment: comment,
        },
      });

      if (requestResult.count !== 1) {
        throw new Error("This request has already been decided, so it can't be withdrawn. Refresh the page to see its status. If it was approved, you can cancel it instead.");
      }

      await transaction.leaveApprovalStep.updateMany({
        where: {
          leaveRequestId: request.id,
          status: LeaveApprovalStatus.PENDING,
        },
        data: {
          status: LeaveApprovalStatus.CANCELLED,
          decidedAt: now,
          decisionComment: comment ?? "Request withdrawn by employee.",
        },
      });

      await transaction.leaveRequestAcknowledgement.updateMany({
        where: {
          leaveRequestId: request.id,
          status: LeaveAcknowledgementStatus.PENDING,
        },
        data: {
          status: LeaveAcknowledgementStatus.CANCELLED,
          comment: comment ?? "Request withdrawn by employee.",
        },
      });

      if (request.leaveBalanceId) {
        const balance = await transaction.employeeLeaveBalance.findUnique({
          where: {
            id: request.leaveBalanceId,
          },
          select: {
            id: true,
            reserved: true,
            taken: true,
            availableBalance: true,
          },
        });

        if (!balance) {
          throw new Error(
            "We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.",
          );
        }

        const next = applyLeaveRelease(
          {
            reserved: balance.reserved.toString(),
            taken: balance.taken.toString(),
            availableBalance: balance.availableBalance.toString(),
          },
          quantity,
        );

        const balanceResult = await transaction.employeeLeaveBalance.updateMany(
          {
            where: {
              id: balance.id,
              reserved: balance.reserved,
              taken: balance.taken,
              availableBalance: balance.availableBalance,
            },
            data: {
              reserved: new Prisma.Decimal(next.reserved),
              taken: new Prisma.Decimal(next.taken),
              availableBalance: new Prisma.Decimal(next.availableBalance),
              lastCalculatedAt: now,
            },
          },
        );

        if (balanceResult.count !== 1) {
          throw new Error(
            "Someone else changed this leave balance at the same time. Refresh the page and try again.",
          );
        }

        await transaction.leaveBalanceTransaction.create({
          data: {
            employeeId: request.employeeId,
            contractId: request.contractId,
            leaveTypeId: request.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.REQUEST_RELEASED,
            quantity: balanceQuantity(request),
            balanceBefore: balance.availableBalance,
            balanceAfter: new Prisma.Decimal(next.availableBalance),
            effectiveDate: now,
            referenceType: "LeaveRequest",
            referenceId: request.id,
            description: `Released reserved leave for withdrawn request${leaveRequestAuditSuffix(request.requestNumber)}.`,
            createdByUserId: user.id,
          },
        });
      }

      const vacationSliceQuantity = readPersistedVacationSliceQuantity(
        request as { vacationSliceQuantity?: Prisma.Decimal | null },
      );
      await applyVacationSliceBalanceMovement({
        transaction,
        movement: "release",
        vacationSliceQuantity,
        employeeId: request.employeeId,
        contractId: request.contractId,
        organizationId: request.organizationId,
        leaveRequestId: request.id,
        requestNumber: request.requestNumber,
        actorUserId: user.id,
        effectiveDate: now,
        description: `Released vacation slice for withdrawn personal leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
      });

      await transaction.auditEvent.create({
        data: {
          userId: user.id,
          moduleKey: "hr",
          action: "WITHDRAW",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: `Withdrew leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
          newValues: {
            status: LeaveRequestStatus.WITHDRAWN,
            comment,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
      await withdrawPendingChange(transaction, request.id, user.id, comment);
      governed = await cancelLeaveWorkflow(transaction, request.id, user.id, comment);
    }, { maxWait: 10_000, timeout: 30_000 });

    await syncLeaveWorkflow(request.id, {
      eventType: "WITHDRAWN",
      actorUserId: user.id,
      comment,
    });

    try {
      // The governance engine tells the officers and the employee itself.
      if (!governed) await notifyApprovers({
        requestId: request.id,
        requestNumber: request.requestNumber,
        leaveTypeName: leaveRequestTypeName(request),
        title: "Leave request withdrawn",
        message: `${user.employee.firstName} ${user.employee.lastName} withdrew their ${leaveRequestTypeName(request)} request (${request.requestNumber ?? "leave request"}).`,
        severity: NotificationSeverity.INFORMATION,
        recipients: request.approvalSteps
          .map((step) => step.approverUser)
          .filter((approver): approver is NonNullable<typeof approver> =>
            Boolean(approver),
          ),
      });
    } catch (notificationError) {
      console.error(
        "Leave request withdrawn but approver notification failed:",
        notificationError,
      );
    }

    await afterLeaveChange({ organizationId: request.organizationId, leaveRequestId: request.id, actorUserId: user.id, awayChanged: true });

    revalidatePath("/people/leave");
    revalidatePath(`/people/leave/${request.id}`);
    revalidatePath("/people/leave/balances");
    revalidatePath("/notifications");

    return {
      status: "success",
      message: "Leave request withdrawn.",
    };
  } catch (error) {
    console.error("Unable to withdraw leave request:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave request could not be withdrawn.",
    };
  }
}

export async function cancelLeaveRequest(
  _previousState: LeaveLifecycleFormState,
  formData: FormData,
): Promise<LeaveLifecycleFormState> {
  const leaveRequestId = textValue(formData, "leaveRequestId");
  const comment = nullableText(formData, "comment");

  if (!leaveRequestId) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  if (!comment) {
    return {
      status: "error",
      message: "A comment is required when cancelling approved leave.",
    };
  }

  let loaded;

  try {
    loaded = await loadLeaveRequestForCancel(leaveRequestId);
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "An active employee-linked user is required.",
    };
  }

  if (!loaded.ok) {
    return {
      status: "error",
      message: loaded.error,
    };
  }

  const { user, request, byHr } = loaded;
  const actorName = user.employee
    ? `${user.employee.firstName} ${user.employee.lastName}`
    : `${user.firstName} ${user.lastName}`;

  if (request.status !== LeaveRequestStatus.APPROVED) {
    return {
      status: "error",
      message: "Only approved leave can be cancelled. Refresh the page to see this request's latest status.",
    };
  }

  // Today in Trinidad, not UTC: from 8 PM local the UTC date is tomorrow.
  const today = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  const leaveStart = startOfUtcDay(request.startDate);

  // The employee may cancel only before the leave starts. HR may cancel
  // afterwards too (early return, entered in error): the request is kept
  // as CANCELLED and the balance is restored, instead of deleting it.
  if (!byHr && leaveStart <= today) {
    return {
      status: "error",
      message:
        "Approved leave that has already started cannot be cancelled from this screen.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const quantity = balanceQuantity(request).toString();

  // Where the organisation set a workflow for cancelling, it decides.
  const workflow = await changeWorkflow({
    organizationId: request.organizationId,
    employeeId: request.employeeId,
    category: request.leaveType.category,
    kind: "CANCEL",
  });
  if (workflow) {
    const asked = await askForLeaveChange(
      { userId: user.id, organizationId: request.organizationId, audit: metadata },
      { leaveRequestId: request.id, kind: "CANCEL", workflow, reason: comment },
    );
    revalidatePath("/people/leave");
    revalidatePath(`/people/leave/${request.id}`);
    return { status: asked.ok ? "success" : "error", message: asked.message };
  }

  try {
    let governed = false;
    await prisma.$transaction(async (transaction) => {
      const requestResult = await transaction.leaveRequest.updateMany({
        where: {
          id: request.id,
          status: LeaveRequestStatus.APPROVED,
        },
        data: {
          status: LeaveRequestStatus.CANCELLED,
          cancelledAt: now,
          finalDecisionComment: comment,
        },
      });

      if (requestResult.count !== 1) {
        throw new Error("Only approved leave can be cancelled. Refresh the page to see this request's latest status.");
      }

      if (request.leaveBalanceId) {
        const balance = await transaction.employeeLeaveBalance.findUnique({
          where: {
            id: request.leaveBalanceId,
          },
          select: {
            id: true,
            reserved: true,
            taken: true,
            availableBalance: true,
          },
        });

        if (!balance) {
          throw new Error(
            "We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.",
          );
        }

        const next = applyLeaveCancelTaken(
          {
            reserved: balance.reserved.toString(),
            taken: balance.taken.toString(),
            availableBalance: balance.availableBalance.toString(),
          },
          quantity,
        );

        const balanceResult = await transaction.employeeLeaveBalance.updateMany(
          {
            where: {
              id: balance.id,
              reserved: balance.reserved,
              taken: balance.taken,
              availableBalance: balance.availableBalance,
            },
            data: {
              reserved: new Prisma.Decimal(next.reserved),
              taken: new Prisma.Decimal(next.taken),
              availableBalance: new Prisma.Decimal(next.availableBalance),
              lastCalculatedAt: now,
            },
          },
        );

        if (balanceResult.count !== 1) {
          throw new Error(
            "Someone else changed this leave balance at the same time. Refresh the page and try again.",
          );
        }

        await transaction.leaveBalanceTransaction.create({
          data: {
            employeeId: request.employeeId,
            contractId: request.contractId,
            leaveTypeId: request.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: LeaveBalanceTransactionType.REVERSAL,
            quantity: balanceQuantity(request),
            balanceBefore: balance.availableBalance,
            balanceAfter: new Prisma.Decimal(next.availableBalance),
            effectiveDate: now,
            referenceType: "LeaveRequest",
            referenceId: request.id,
            description: `Reversed taken leave for cancelled request${leaveRequestAuditSuffix(request.requestNumber)}.`,
            createdByUserId: user.id,
          },
        });
      }

      const vacationSliceQuantity = readPersistedVacationSliceQuantity(
        request as { vacationSliceQuantity?: Prisma.Decimal | null },
      );
      await applyVacationSliceBalanceMovement({
        transaction,
        movement: "cancelTaken",
        vacationSliceQuantity,
        employeeId: request.employeeId,
        contractId: request.contractId,
        organizationId: request.organizationId,
        leaveRequestId: request.id,
        requestNumber: request.requestNumber,
        actorUserId: user.id,
        effectiveDate: now,
        description: `Reversed vacation slice for cancelled personal leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
      });

      await transaction.auditEvent.create({
        data: {
          userId: user.id,
          moduleKey: "hr",
          action: "CANCEL",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: byHr
            ? `HR cancelled approved leave request${leaveRequestAuditSuffix(request.requestNumber)} for the employee.`
            : `Cancelled approved leave request${leaveRequestAuditSuffix(request.requestNumber)}.`,
          newValues: {
            status: LeaveRequestStatus.CANCELLED,
            comment,
            cancelledByHr: byHr,
            afterStart: leaveStart <= today,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
      await withdrawPendingChange(transaction, request.id, user.id, comment);
      governed = await cancelLeaveWorkflow(transaction, request.id, user.id, comment);
    }, { maxWait: 10_000, timeout: 30_000 });

    await syncLeaveWorkflow(request.id, {
      eventType: "CANCELLED",
      actorUserId: user.id,
      comment,
    });

    try {
      // The governance engine tells the officers and the employee itself.
      if (!governed) await notifyApprovers({
        requestId: request.id,
        requestNumber: request.requestNumber,
        leaveTypeName: leaveRequestTypeName(request),
        title: "Approved leave cancelled",
        message: byHr
          ? `${actorName} (HR) cancelled the approved ${leaveRequestTypeName(request)} request (${request.requestNumber ?? "leave request"}): ${comment}`
          : `${actorName} cancelled their approved ${leaveRequestTypeName(request)} request (${request.requestNumber ?? "leave request"}): ${comment}`,
        severity: NotificationSeverity.WARNING,
        // HR cancelling: the employee is told too, and HR is not told
        // about their own action.
        recipients: [
          ...request.approvalSteps.map((step) => step.approverUser),
          ...(byHr ? [request.employee.user] : []),
        ].filter(
          (person): person is NonNullable<typeof person> =>
            Boolean(person) && person?.id !== user.id,
        ),
      });
    } catch (notificationError) {
      console.error(
        "Leave request cancelled but approver notification failed:",
        notificationError,
      );
    }

    await afterLeaveChange({ organizationId: request.organizationId, leaveRequestId: request.id, actorUserId: user.id, awayChanged: true });

    revalidatePath("/people/leave");
    revalidatePath(`/people/leave/${request.id}`);
    revalidatePath("/people/leave/balances");
    revalidatePath("/notifications");

    return {
      status: "success",
      message: "Approved leave cancelled.",
    };
  } catch (error) {
    console.error("Unable to cancel leave request:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave request could not be cancelled.",
    };
  }
}

/**
 * Balance impact still on the ledger for this request status.
 * Terminal statuses that already released/reversed balance must not restore again.
 */
function leaveDeleteBalanceRestore(
  status: LeaveRequestStatus,
): "release" | "cancelTaken" | "none" {
  switch (status) {
    case LeaveRequestStatus.SUBMITTED:
    case LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT:
    case LeaveRequestStatus.PENDING_APPROVAL:
    case LeaveRequestStatus.MANAGER_APPROVED:
      return "release";
    case LeaveRequestStatus.APPROVED:
    case LeaveRequestStatus.RECEIVED:
      return "cancelTaken";
    case LeaveRequestStatus.DRAFT:
    case LeaveRequestStatus.REJECTED:
    case LeaveRequestStatus.CANCELLED:
    case LeaveRequestStatus.WITHDRAWN:
    case LeaveRequestStatus.RETURNED:
      return "none";
    default:
      return "none";
  }
}

/**
 * Admin hard-delete (leave.manage). Removes the request from active lists and
 * reverses reserved/taken balance when the request still consumes balance.
 * Already-released statuses (rejected / cancelled / withdrawn) skip restore.
 */
export async function deleteLeaveRequest(
  _previousState: LeaveLifecycleFormState,
  formData: FormData,
): Promise<LeaveLifecycleFormState> {
  const leaveRequestId = textValue(formData, "leaveRequestId");
  const comment = nullableText(formData, "comment");

  if (!leaveRequestId) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  const gate = await requireActor("leave.manage");
  if (!gate.ok) {
    return { status: "error", message: gate.message };
  }

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };

  let organizationId: string | null = null;
  let actorUser: Awaited<ReturnType<typeof requireCurrentUser>>;

  try {
    actorUser = await requireCurrentUser();
    organizationId =
      actorUser.employee?.organizationId ?? actorUser.organizationId;
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  if (!organizationId) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const request = await prisma.leaveRequest.findFirst({
    where: {
      id: leaveRequestId,
      organizationId,
    },
    include: {
      leaveType: {
        select: {
          name: true,
          code: true,
        },
      },
      employee: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeNumber: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              isActive: true,
            },
          },
        },
      },
      attachments: {
        select: {
          storageKey: true,
        },
      },
    },
  });

  if (!request) {
    return {
      status: "error",
      message: "We couldn't find this leave request. It may have been deleted — refresh the page.",
    };
  }

  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    organizationId,
  );

  if (!organizationAccess.ok) {
    return {
      status: "error",
      message: organizationAccess.message,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();
  const quantity = balanceQuantity(request).toString();
  const restoreKind = leaveDeleteBalanceRestore(request.status);
  const attachmentKeys = request.attachments.map((item) => item.storageKey);
  const requestNumber = request.requestNumber;
  const employeeUser = request.employee.user;
  const leaveTypeName = leaveRequestTypeName(request);
  const employeeDisplayName = `${request.employee.firstName} ${request.employee.lastName}`;

  try {
    await prisma.$transaction(async (transaction) => {
      if (request.leaveBalanceId && restoreKind !== "none") {
        const balance = await transaction.employeeLeaveBalance.findUnique({
          where: {
            id: request.leaveBalanceId,
          },
          select: {
            id: true,
            reserved: true,
            taken: true,
            availableBalance: true,
          },
        });

        if (!balance) {
          throw new Error(
            "We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.",
          );
        }

        const snapshot = {
          reserved: balance.reserved.toString(),
          taken: balance.taken.toString(),
          availableBalance: balance.availableBalance.toString(),
        };

        const next =
          restoreKind === "release"
            ? applyLeaveRelease(snapshot, quantity)
            : applyLeaveCancelTaken(snapshot, quantity);

        const balanceResult = await transaction.employeeLeaveBalance.updateMany(
          {
            where: {
              id: balance.id,
              reserved: balance.reserved,
              taken: balance.taken,
              availableBalance: balance.availableBalance,
            },
            data: {
              reserved: new Prisma.Decimal(next.reserved),
              taken: new Prisma.Decimal(next.taken),
              availableBalance: new Prisma.Decimal(next.availableBalance),
              lastCalculatedAt: now,
            },
          },
        );

        if (balanceResult.count !== 1) {
          throw new Error(
            "Someone else changed this leave balance at the same time. Refresh the page and try again.",
          );
        }

        await transaction.leaveBalanceTransaction.create({
          data: {
            employeeId: request.employeeId,
            contractId: request.contractId,
            leaveTypeId: request.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType:
              restoreKind === "release"
                ? LeaveBalanceTransactionType.REQUEST_RELEASED
                : LeaveBalanceTransactionType.REVERSAL,
            quantity: balanceQuantity(request),
            balanceBefore: balance.availableBalance,
            balanceAfter: new Prisma.Decimal(next.availableBalance),
            effectiveDate: now,
            referenceType: "LeaveRequest",
            referenceId: request.id,
            description:
              restoreKind === "release"
                ? `Released reserved leave for admin-deleted request${leaveRequestAuditSuffix(requestNumber)}.`
                : `Reversed taken leave for admin-deleted request${leaveRequestAuditSuffix(requestNumber)}.`,
            createdByUserId: actorUser.id,
          },
        });
      }

      if (restoreKind !== "none") {
        const vacationSliceQuantity = readPersistedVacationSliceQuantity(
          request as { vacationSliceQuantity?: Prisma.Decimal | null },
        );
        await applyVacationSliceBalanceMovement({
          transaction,
          movement: restoreKind === "release" ? "release" : "cancelTaken",
          vacationSliceQuantity,
          employeeId: request.employeeId,
          contractId: request.contractId,
          organizationId: request.organizationId,
          leaveRequestId: request.id,
          requestNumber,
          actorUserId: actorUser.id,
          effectiveDate: now,
          description:
            restoreKind === "release"
              ? `Released vacation slice for admin-deleted personal leave request${leaveRequestAuditSuffix(requestNumber)}.`
              : `Reversed vacation slice for admin-deleted personal leave request${leaveRequestAuditSuffix(requestNumber)}.`,
        });
      }

      await withdrawPendingChange(transaction, request.id, actorUser.id, comment);
      await cancelLeaveWorkflow(transaction, request.id, actorUser.id, comment);
      await transaction.leaveRequest.delete({
        where: {
          id: request.id,
        },
      });

      await transaction.auditEvent.create({
        data: {
          userId: actorUser.id,
          moduleKey: "hr",
          action: "DELETE",
          entityType: "LeaveRequest",
          entityId: request.id,
          description: `Deleted leave request${leaveRequestAuditSuffix(requestNumber)} for ${request.employee.employeeNumber} (admin void).`,
          oldValues: {
            requestNumber,
            status: request.status,
            employeeId: request.employeeId,
            leaveTypeId: request.leaveTypeId,
            leaveBalanceId: request.leaveBalanceId,
            startDate: request.startDate.toISOString(),
            endDate: request.endDate.toISOString(),
            requestedQuantity: quantity,
            balanceRestore: restoreKind,
            comment,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });

    for (const storageKey of attachmentKeys) {
      try {
        await deleteLeaveAttachmentFile(storageKey);
      } catch (attachmentError) {
        console.error(
          "Leave request deleted but attachment file cleanup failed:",
          attachmentError,
        );
      }
    }

    // One in-app notice to the employee when linked; skip approvers (avoid spam).
    if (employeeUser?.isActive) {
      try {
        const restoredNote =
          restoreKind === "none"
            ? "The request was removed from leave records."
            : "Any leave balance deducted for this request has been restored.";
        await createSystemNotification({
          title: "Leave request deleted",
          message: `HR deleted your ${leaveTypeName} request (${requestNumber ?? "leave request"}). ${restoredNote}`,
          severity: NotificationSeverity.WARNING,
          moduleKey: "hr",
          actionUrl: "/people/leave",
          relatedType: "LeaveRequest",
          relatedId: leaveRequestId,
          recipients: [
            {
              userId: employeeUser.id,
              email: employeeUser.email,
              name: `${employeeUser.firstName} ${employeeUser.lastName}`,
              sendEmail: false,
            },
          ],
        });
      } catch (notificationError) {
        console.error(
          "Leave request deleted but employee notification failed:",
          notificationError,
        );
      }
    }

    revalidatePath("/people/leave");
    revalidatePath(`/people/leave/${leaveRequestId}`);
    revalidatePath("/people/leave/balances");
    revalidatePath("/people/leave/calendar");
    revalidatePath("/notifications");
    revalidatePath(`/people/employees/${request.employeeId}`);

    return {
      status: "success",
      message: `Deleted leave request for ${employeeDisplayName}. Balance restored where applicable.`,
    };
  } catch (error) {
    console.error("Unable to delete leave request:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave request could not be deleted.",
    };
  }
}
