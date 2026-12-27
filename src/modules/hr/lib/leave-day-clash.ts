import { formatDisplayDate } from "@/src/lib/format";
import { leaveStatusLabel } from "@/src/modules/hr/lib/leave-status-label";

/**
 * One rule for every way leave is saved: a person never has two live leave
 * requests on the same calendar day, whatever the leave type. Live means it
 * still holds its days; rejected, cancelled, withdrawn, returned for
 * correction and drafts do not.
 *
 * Half days: nothing books part of a day yet, so any shared day clashes.
 */
export const LEAVE_TAKEN_STATUSES = [
  "SUBMITTED",
  "AWAITING_ACKNOWLEDGEMENT",
  "PENDING_APPROVAL",
  "MANAGER_APPROVED",
  "APPROVED",
  "RECEIVED",
] as const;

export type LeaveTakenStatus = (typeof LEAVE_TAKEN_STATUSES)[number];

export function isLeaveTakenStatus(status: string): status is LeaveTakenStatus {
  return (LEAVE_TAKEN_STATUSES as readonly string[]).includes(status);
}

export type LeaveClash = {
  id: string;
  requestNumber: string | null;
  status: string;
  startDate: Date | string;
  endDate: Date | string;
  leaveTypeName: string;
  leaveTypeCategory: string | null;
  /** Given for an event: its name is told only to the person. */
  isPrivate?: boolean;
  /** The person's name, for when someone else is saving. */
  employeeName: string;
};

/** True when the two inclusive date ranges share at least one day. */
export function leaveRangesShareADay(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/**
 * The plain refusal, naming the existing request, its type, dates and status.
 * `self` when the person is saving their own leave ("You already have…");
 * otherwise the message names them.
 */
export function leaveClashMessage(clash: LeaveClash, options: { self?: boolean } = {}): string {
  const reference = clash.requestNumber ?? "an existing request";
  const from = formatDisplayDate(clash.startDate);
  const to = formatDisplayDate(clash.endDate);
  const days = from === to ? `on ${from}` : `from ${from} to ${to}`;
  const status = leaveStatusLabel(clash.status, clash.leaveTypeCategory);
  const subject = options.self ? "You already have" : `${clash.employeeName.trim() || "This person"} already has`;
  const fix = clash.requestNumber
    ? `Choose other dates, or change or cancel ${clash.requestNumber} first.`
    : "Choose other dates, or change or cancel that request first.";
  const leave = clash.isPrivate && !options.self ? "leave" : clash.leaveTypeName;
  return `${subject} ${leave} on these days: ${reference}, ${days} (${status}). Leave can't be recorded twice for the same day. ${fix}`;
}
