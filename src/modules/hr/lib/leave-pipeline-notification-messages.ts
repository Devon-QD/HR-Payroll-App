/**
 * Pure leave category-pipeline notification copy.
 * Used by in-app + email bodies (no PDF statement product).
 */

import { formatDisplayDate } from "@/src/lib/format";

export type LeavePipelineNotificationCopy = {
  title: string;
  message: string;
  emailSubject: string;
  actionLabel: string;
};

export type LeavePipelineRequestMessageInput = {
  leaveTypeName: string;
  requestNumber?: string | null;
  startDate: string | Date;
  endDate: string | Date;
  /** Chargeable / requested days as a decimal string. */
  chargeableDays: string;
};

export type LeavePipelineBalanceMessageInput = {
  remainingBalance?: string | null;
  cycleStart?: string | Date | null;
  cycleEnd?: string | Date | null;
};

export type LeavePipelineStepKind = "ACKNOWLEDGE" | "APPROVE";

function requestLabel(requestNumber: string | null | undefined): string {
  const trimmed = requestNumber?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "leave request";
}

function formatDays(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return value;
  }
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(parsed);
}

function formatDateRange(
  startDate: string | Date,
  endDate: string | Date,
): string {
  return `${formatDisplayDate(startDate)} – ${formatDisplayDate(endDate)}`;
}

function formatPeriod(
  cycleStart: string | Date | null | undefined,
  cycleEnd: string | Date | null | undefined,
): string | null {
  if (cycleStart == null || cycleEnd == null || cycleStart === "" || cycleEnd === "") {
    return null;
  }
  return `${formatDisplayDate(cycleStart)} – ${formatDisplayDate(cycleEnd)}`;
}

function balanceSentence(input: LeavePipelineBalanceMessageInput): string {
  const remaining =
    input.remainingBalance != null && input.remainingBalance !== ""
      ? formatDays(input.remainingBalance)
      : null;
  const period = formatPeriod(input.cycleStart, input.cycleEnd);

  if (remaining != null && period) {
    return ` Remaining balance: ${remaining} day(s) left for the entitlement period ${period}.`;
  }
  if (remaining != null) {
    return ` Remaining balance: ${remaining} day(s) left.`;
  }
  if (period) {
    return ` Entitlement period: ${period}.`;
  }
  return "";
}

/**
 * Sick ACK pipeline terminal — HR recorded/received the absence.
 * Must not read as “approved vacation”.
 */
export function buildSickLeaveReceivedNotification(
  input: LeavePipelineRequestMessageInput & LeavePipelineBalanceMessageInput,
): LeavePipelineNotificationCopy {
  const label = requestLabel(input.requestNumber);
  const days = formatDays(input.chargeableDays);
  const range = formatDateRange(input.startDate, input.endDate);

  return {
    title: "Sick leave recorded",
    message: `HR has recorded your ${input.leaveTypeName} (${label}) for ${range} (${days} chargeable day(s)). This confirms that the absence was received and recorded — it is not a vacation approval.${balanceSentence(input)}`,
    emailSubject: `Sick leave recorded · ${label}`,
    actionLabel: "View leave request",
  };
}

/** Vacation (and other APPROVE-pipeline) final approval. */
export function buildVacationApprovedNotification(
  input: LeavePipelineRequestMessageInput &
    LeavePipelineBalanceMessageInput & {
      /** When VACATION (default), title says “Vacation approved”. */
      leaveTypeCategory?: string | null;
    },
): LeavePipelineNotificationCopy {
  const label = requestLabel(input.requestNumber);
  const days = formatDays(input.chargeableDays);
  const range = formatDateRange(input.startDate, input.endDate);
  const isVacation =
    !input.leaveTypeCategory || input.leaveTypeCategory === "VACATION";

  return {
    title: `${isVacation ? "Vacation approved" : "Leave request approved"} · ${days} day(s) deducted`,
    // Sent once HR has verified (the last step): the balance is now final.
    message: `Your ${input.leaveTypeName} request (${label}) for ${range} was approved and verified by HR. ${days} day(s) deducted from your ${input.leaveTypeName} balance.${balanceSentence(input)}`,
    emailSubject: `Approved · ${days} day(s) deducted · ${label}`,
    actionLabel: "View leave request",
  };
}

/** Vacation (and other APPROVE-pipeline) rejection — reason is mandatory. */
export function buildVacationRejectedNotification(
  input: LeavePipelineRequestMessageInput & {
    reason: string;
    leaveTypeCategory?: string | null;
  },
): LeavePipelineNotificationCopy {
  const label = requestLabel(input.requestNumber);
  const days = formatDays(input.chargeableDays);
  const range = formatDateRange(input.startDate, input.endDate);
  const reason = input.reason.trim();
  const isVacation =
    !input.leaveTypeCategory || input.leaveTypeCategory === "VACATION";

  return {
    title: isVacation ? "Vacation rejected" : "Leave request rejected",
    message: `Your ${input.leaveTypeName} request (${label}) for ${range} (${days} day(s)) was rejected. Reason: ${reason}`,
    emailSubject: `Rejected · ${label}`,
    actionLabel: "View leave request",
  };
}

/**
 * Copy for the people on the route who already acted (an approver before
 * the rejecting step, or whoever applied on the employee's behalf), so the
 * outcome reaches them and not only the employee.
 */
export function buildLeaveRejectedRouteNotification(
  input: LeavePipelineRequestMessageInput & {
    reason: string;
    employeeDisplayName: string;
  },
): LeavePipelineNotificationCopy {
  const label = requestLabel(input.requestNumber);
  const days = formatDays(input.chargeableDays);
  const range = formatDateRange(input.startDate, input.endDate);

  return {
    title: "Leave request rejected",
    message: `${input.employeeDisplayName}'s ${input.leaveTypeName} request (${label}) for ${range} (${days} day(s)) was rejected. Reason: ${input.reason.trim()}`,
    emailSubject: `Rejected · ${label}`,
    actionLabel: "View leave request",
  };
}

/**
 * “Your turn” ping for the next ack or approval step assignee.
 */
export function buildLeaveStepAssigneeNotification(input: {
  stepKind: LeavePipelineStepKind;
  employeeDisplayName: string;
  leaveTypeName: string;
  requestNumber?: string | null;
  startDate: string | Date;
  endDate: string | Date;
  chargeableDays: string;
}): LeavePipelineNotificationCopy {
  const label = requestLabel(input.requestNumber);
  const days = formatDays(input.chargeableDays);
  const range = formatDateRange(input.startDate, input.endDate);
  const isAck = input.stepKind === "ACKNOWLEDGE";

  return {
    title: isAck
      ? "Leave acknowledgement required"
      : "Leave approval required",
    message: isAck
      ? `${input.employeeDisplayName} requested ${days} day(s) of ${input.leaveTypeName} (${label}) for ${range}. It is your turn to acknowledge.`
      : `${input.employeeDisplayName} requested ${days} day(s) of ${input.leaveTypeName} (${label}) for ${range}. It is your turn to approve or reject.`,
    emailSubject: isAck
      ? `Leave acknowledgement · ${label}`
      : `Leave approval required · ${label}`,
    actionLabel: "Review leave request",
  };
}
