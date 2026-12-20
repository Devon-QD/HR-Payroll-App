/**
 * Leave that has reached its final "yes" and so counts for pay: approved, or
 * recorded (an acknowledge route, e.g. sick leave by default, ends RECEIVED,
 * not APPROVED). Every payroll read of leave uses this one list.
 */
export const LEAVE_COUNTS_FOR_PAY_STATUSES = ["APPROVED", "RECEIVED"] as const;

export type LeaveCountsForPayStatus = (typeof LEAVE_COUNTS_FOR_PAY_STATUSES)[number];

/** Prisma `status` filter for leave that counts for pay. */
export function leaveCountsForPayWhere(): { in: LeaveCountsForPayStatus[] } {
  return { in: [...LEAVE_COUNTS_FOR_PAY_STATUSES] };
}

export function leaveCountsForPay(status: string): boolean {
  return (LEAVE_COUNTS_FOR_PAY_STATUSES as readonly string[]).includes(status);
}
