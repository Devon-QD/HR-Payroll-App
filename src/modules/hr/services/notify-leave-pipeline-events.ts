/**
 * Leave category-pipeline notifications (in-app + email via createSystemNotification).
 *
 * Outcomes:
 * - SICK ACK → RECEIVED (HR recorded; not vacation approval)
 * - VACATION/APPROVE → APPROVED / REJECTED (with balance + period / reason)
 * - Step assignees get “your turn” pings
 */

import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  buildLeaveRejectedRouteNotification,
  buildLeaveStepAssigneeNotification,
  buildSickLeaveReceivedNotification,
  buildVacationApprovedNotification,
  buildVacationRejectedNotification,
  type LeavePipelineNotificationCopy,
  type LeavePipelineStepKind,
} from "@/src/modules/hr/lib/leave-pipeline-notification-messages";
import { resolveRecipientsByPermission } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import {
  createSystemNotification,
  type SystemNotificationRecipient,
} from "@/src/modules/notifications/services/create-system-notification";

export type LeavePipelineBalanceSnapshot = {
  remainingBalance: string;
  cycleStart: Date;
  cycleEnd: Date;
};

async function safeNotify(label: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    console.error(`[notify-leave-pipeline] ${label} failed:`, error);
  }
}

export async function loadLeaveBalanceSnapshot(
  leaveBalanceId: string | null | undefined,
): Promise<LeavePipelineBalanceSnapshot | null> {
  if (!leaveBalanceId) {
    return null;
  }

  const balance = await prisma.employeeLeaveBalance.findUnique({
    where: { id: leaveBalanceId },
    select: {
      availableBalance: true,
      cycleStart: true,
      cycleEnd: true,
    },
  });

  if (!balance) {
    return null;
  }

  return {
    remainingBalance: balance.availableBalance.toString(),
    cycleStart: balance.cycleStart,
    cycleEnd: balance.cycleEnd,
  };
}

function employeeRecipient(user: {
  id: string;
  email: string | null;
  firstName: string;
  lastName: string;
  isActive: boolean;
} | null | undefined): SystemNotificationRecipient[] {
  if (!user?.isActive) {
    return [];
  }

  return [
    {
      userId: user.id,
      email: user.email,
      name: `${user.firstName} ${user.lastName}`,
      sendEmail: Boolean(user.email),
    },
  ];
}

async function sendEmployeeCopy(input: {
  leaveRequestId: string;
  copy: LeavePipelineNotificationCopy;
  severity: NotificationSeverity;
  recipients: SystemNotificationRecipient[];
}) {
  if (input.recipients.length === 0) {
    return;
  }

  await createSystemNotification({
    title: input.copy.title,
    message: input.copy.message,
    severity: input.severity,
    moduleKey: "hr",
    actionUrl: `/people/leave/${input.leaveRequestId}`,
    relatedType: "LeaveRequest",
    relatedId: input.leaveRequestId,
    recipients: input.recipients,
    email: {
      subject: input.copy.emailSubject,
      actionLabel: input.copy.actionLabel,
      textBody: input.copy.message,
    },
  });
}

export type NotifyLeavePipelineOutcomeInput = {
  leaveRequestId: string;
  leaveTypeName: string;
  leaveTypeCategory?: string | null;
  requestNumber: string | null;
  startDate: Date;
  endDate: Date;
  chargeableDays: string;
  leaveBalanceId?: string | null;
  /** Optional preloaded balance (avoids a second read after the decision txn). */
  balance?: LeavePipelineBalanceSnapshot | null;
  employeeUser: {
    id: string;
    email: string | null;
    firstName: string;
    lastName: string;
    isActive: boolean;
  } | null;
};

/**
 * Route terminal leave-pipeline employee notifications.
 * Runtime should call this after commit for RECEIVED / APPROVED / REJECTED.
 */
export async function notifyLeavePipelineTerminalOutcome(
  input: NotifyLeavePipelineOutcomeInput & {
    outcome: "RECEIVED" | "APPROVED" | "REJECTED";
    reason?: string | null;
  },
): Promise<void> {
  if (input.outcome === "RECEIVED") {
    await notifyLeaveRequestReceived(input);
    return;
  }
  if (input.outcome === "APPROVED") {
    await notifyLeaveRequestApproved(input);
    return;
  }
  await notifyLeaveRequestRejected({
    ...input,
    reason: (input.reason ?? "").trim() || "No reason provided",
  });
}

/** Sick ACK pipeline terminal: status RECEIVED after final HR ack. */
export async function notifyLeaveRequestReceived(
  input: NotifyLeavePipelineOutcomeInput,
): Promise<void> {
  await safeNotify("received", async () => {
    const balance =
      input.balance !== undefined
        ? input.balance
        : await loadLeaveBalanceSnapshot(input.leaveBalanceId);
    const copy = buildSickLeaveReceivedNotification({
      leaveTypeName: input.leaveTypeName,
      requestNumber: input.requestNumber,
      startDate: input.startDate,
      endDate: input.endDate,
      chargeableDays: input.chargeableDays,
      remainingBalance: balance?.remainingBalance ?? null,
      cycleStart: balance?.cycleStart ?? null,
      cycleEnd: balance?.cycleEnd ?? null,
    });

    await sendEmployeeCopy({
      leaveRequestId: input.leaveRequestId,
      copy,
      severity: NotificationSeverity.SUCCESS,
      recipients: employeeRecipient(input.employeeUser),
    });
  });
}

/** Vacation / APPROVE-pipeline terminal APPROVED. */
export async function notifyLeaveRequestApproved(
  input: NotifyLeavePipelineOutcomeInput,
): Promise<void> {
  await safeNotify("approved", async () => {
    const balance =
      input.balance !== undefined
        ? input.balance
        : await loadLeaveBalanceSnapshot(input.leaveBalanceId);
    const copy = buildVacationApprovedNotification({
      leaveTypeName: input.leaveTypeName,
      leaveTypeCategory: input.leaveTypeCategory,
      requestNumber: input.requestNumber,
      startDate: input.startDate,
      endDate: input.endDate,
      chargeableDays: input.chargeableDays,
      remainingBalance: balance?.remainingBalance ?? null,
      cycleStart: balance?.cycleStart ?? null,
      cycleEnd: balance?.cycleEnd ?? null,
    });

    await sendEmployeeCopy({
      leaveRequestId: input.leaveRequestId,
      copy,
      severity: NotificationSeverity.SUCCESS,
      recipients: employeeRecipient(input.employeeUser),
    });
  });
}

/** Vacation / APPROVE-pipeline REJECTED — reason required. */
export async function notifyLeaveRequestRejected(
  input: NotifyLeavePipelineOutcomeInput & { reason: string },
): Promise<void> {
  await safeNotify("rejected", async () => {
    const copy = buildVacationRejectedNotification({
      leaveTypeName: input.leaveTypeName,
      leaveTypeCategory: input.leaveTypeCategory,
      requestNumber: input.requestNumber,
      startDate: input.startDate,
      endDate: input.endDate,
      chargeableDays: input.chargeableDays,
      reason: input.reason,
    });

    await sendEmployeeCopy({
      leaveRequestId: input.leaveRequestId,
      copy,
      severity: NotificationSeverity.WARNING,
      recipients: employeeRecipient(input.employeeUser),
    });
  });

  // The rest of the route: approvers who passed it on before it was
  // rejected, and whoever applied on the employee's behalf.
  await safeNotify("rejected-route", async () => {
    const request = await prisma.leaveRequest.findUnique({
      where: { id: input.leaveRequestId },
      select: {
        createdByUserId: true,
        finalDecisionByUserId: true,
        employee: { select: { firstName: true, lastName: true } },
        approvalSteps: {
          where: { status: "APPROVED", approverUserId: { not: null } },
          select: { approverUserId: true },
        },
      },
    });

    if (!request) {
      return;
    }

    const userIds = rejectedRouteUserIds({
      approverUserIds: request.approvalSteps.map((step) => step.approverUserId),
      createdByUserId: request.createdByUserId,
      employeeUserId: input.employeeUser?.id ?? null,
      decidedByUserId: request.finalDecisionByUserId,
    });

    if (userIds.length === 0) {
      return;
    }

    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, isActive: true },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
      },
    });

    const copy = buildLeaveRejectedRouteNotification({
      employeeDisplayName: `${request.employee.firstName} ${request.employee.lastName}`,
      leaveTypeName: input.leaveTypeName,
      requestNumber: input.requestNumber,
      startDate: input.startDate,
      endDate: input.endDate,
      chargeableDays: input.chargeableDays,
      reason: input.reason,
    });

    await sendEmployeeCopy({
      leaveRequestId: input.leaveRequestId,
      copy,
      severity: NotificationSeverity.INFORMATION,
      recipients: users.flatMap((user) => employeeRecipient(user)),
    });
  });
}

/**
 * Who else hears about a rejection: earlier approvers and the on-behalf
 * submitter, never the employee (already told) or the person who rejected.
 */
export function rejectedRouteUserIds(input: {
  approverUserIds: ReadonlyArray<string | null>;
  createdByUserId: string | null;
  employeeUserId: string | null;
  decidedByUserId: string | null;
}): string[] {
  const ids = new Set<string>();
  for (const id of [...input.approverUserIds, input.createdByUserId]) {
    if (id && id !== input.employeeUserId && id !== input.decidedByUserId) {
      ids.add(id);
    }
  }
  return [...ids];
}

export type NotifyLeaveStepAssigneesInput = {
  leaveRequestId: string;
  organizationId: string;
  stepKind: LeavePipelineStepKind;
  employeeDisplayName: string;
  leaveTypeName: string;
  requestNumber: string | null;
  startDate: Date;
  endDate: Date;
  chargeableDays: string;
  /** Explicit assignees (user ids). Empty → fall back to capability pool when set. */
  recipients: readonly SystemNotificationRecipient[];
  /**
   * When no explicit recipients, notify users with this permission
   * (e.g. leave.manage for HR capability steps).
   */
  fallbackCapabilityCode?: string | null;
  excludeUserIds?: readonly string[];
};

/**
 * Resolve explicit step assignees to active users only.
 * Fills missing email/name so in-app alerts + optional email stay consistent
 * even when callers only know the user id (e.g. next acknowledgement row).
 */
async function resolveExplicitStepAssignees(
  recipients: readonly SystemNotificationRecipient[],
  excludeUserIds: readonly string[],
): Promise<SystemNotificationRecipient[]> {
  const excluded = new Set(excludeUserIds);
  const byInput = new Map<string, SystemNotificationRecipient>();
  for (const recipient of recipients) {
    if (!recipient.userId || excluded.has(recipient.userId)) {
      continue;
    }
    byInput.set(recipient.userId, recipient);
  }

  const userIds = [...byInput.keys()];
  if (userIds.length === 0) {
    return [];
  }

  const users = await prisma.user.findMany({
    where: {
      id: { in: userIds },
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
    },
  });

  return users.map((user) => {
    const input = byInput.get(user.id)!;
    const email = input.email || user.email;
    const name =
      input.name ||
      `${user.firstName} ${user.lastName}`.trim() ||
      null;
    return {
      userId: user.id,
      email,
      name,
      sendEmail: input.sendEmail !== false && Boolean(email),
    };
  });
}

/** “Your turn” ping for the next pipeline step (assignee only — not the whole org). */
export async function notifyLeaveStepAssignees(
  input: NotifyLeaveStepAssigneesInput,
): Promise<void> {
  await safeNotify("step-assignee", async () => {
    const excludeUserIds = input.excludeUserIds ?? [];
    let recipients = await resolveExplicitStepAssignees(
      input.recipients,
      excludeUserIds,
    );

    if (recipients.length === 0 && input.fallbackCapabilityCode) {
      recipients = await resolveRecipientsByPermission(
        input.organizationId,
        input.fallbackCapabilityCode,
        {
          excludeUserIds,
          sendEmail: true,
        },
      );
    }

    if (recipients.length === 0) {
      return;
    }

    const copy = buildLeaveStepAssigneeNotification({
      stepKind: input.stepKind,
      employeeDisplayName: input.employeeDisplayName,
      leaveTypeName: input.leaveTypeName,
      requestNumber: input.requestNumber,
      startDate: input.startDate,
      endDate: input.endDate,
      chargeableDays: input.chargeableDays,
    });

    await createSystemNotification({
      title: copy.title,
      message: copy.message,
      severity: NotificationSeverity.INFORMATION,
      moduleKey: "hr",
      actionUrl: `/people/leave/${input.leaveRequestId}`,
      relatedType: "LeaveRequest",
      relatedId: input.leaveRequestId,
      recipients,
      email: {
        subject: copy.emailSubject,
        actionLabel: copy.actionLabel,
        textBody: copy.message,
      },
    });
  });
}
