import type { Prisma } from "@/generated/prisma/client";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { LEAVE_TAKEN_STATUSES, leaveClashMessage, type LeaveClash } from "@/src/modules/hr/lib/leave-day-clash";

type Db = Pick<Prisma.TransactionClient, "leaveRequest">;

export type LeaveDaysInput = {
  employeeId: string;
  startDate: Date;
  endDate: Date;
  /** The request being changed: it never clashes with itself. */
  exceptRequestId?: string | null;
};

/** The person's live request that shares a day with these dates, if any. */
export async function findLeaveClash(db: Db, input: LeaveDaysInput): Promise<LeaveClash | null> {
  const row = await db.leaveRequest.findFirst({
    where: {
      employeeId: input.employeeId,
      ...(input.exceptRequestId ? { id: { not: input.exceptRequestId } } : {}),
      status: { in: [...LEAVE_TAKEN_STATUSES] },
      startDate: { lte: input.endDate },
      endDate: { gte: input.startDate },
    },
    orderBy: { startDate: "asc" },
    select: {
      id: true,
      requestNumber: true,
      status: true,
      startDate: true,
      endDate: true,
      leaveType: { select: { name: true, category: true, eventVersions: { where: { status: "ACTIVATED" }, take: 1, select: { id: true } } } },
      employee: { select: { firstName: true, lastName: true } },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    requestNumber: row.requestNumber,
    status: row.status,
    startDate: row.startDate,
    endDate: row.endDate,
    leaveTypeName: row.leaveType.name,
    leaveTypeCategory: row.leaveType.category,
    isPrivate: row.leaveType.eventVersions?.length > 0,
    employeeName: `${row.employee.firstName} ${row.employee.lastName}`.trim(),
  };
}

/**
 * Inside the save transaction: wait for any other save of this person's leave
 * days, then look again. Every path that gives a request days takes the same
 * lock, so two saves at the same moment can't both get through.
 * Returns the refusal message, or null when the days are free.
 */
export async function refuseLeaveClashInTransaction(
  tx: Prisma.TransactionClient,
  input: LeaveDaysInput & { self?: boolean },
): Promise<string | null> {
  await lockAdvisoryXact(tx, "leave-days", input.employeeId);
  const clash = await findLeaveClash(tx, input);
  return clash ? leaveClashMessage(clash, { self: input.self }) : null;
}
