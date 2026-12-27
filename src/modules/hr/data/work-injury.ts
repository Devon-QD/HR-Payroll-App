import type { WorkInjuryStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const WORK_INJURY_LABELS: Record<WorkInjuryStatus, string> = {
  REPORTED: "HR has not decided yet",
  CONFIRMED: "Confirmed as work related",
  NOT_WORK: "Not work related",
};

export type WorkInjuryView = {
  leaveRequestId: string;
  status: WorkInjuryStatus;
  /** What the person wrote. Null when this viewer may not read it, or there is nothing. */
  details: string | null;
  detailsHidden: boolean;
  decisionNote: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  mayDecide: boolean;
};

type Viewer = Pick<UserCapabilities, "userId" | "employeeId" | "permissions">;

/**
 * A possible work injury reported with sick leave. Null for everybody but the
 * person, whoever sent the request for them, and the people who manage leave.
 * The words are medical, so HR needs the medical permission to read them.
 */
export async function getWorkInjury(viewer: Viewer, organizationId: string, leaveRequestId: string): Promise<WorkInjuryView | null> {
  const row = await prisma.leaveInjuryReport.findFirst({
    where: { leaveRequestId, leaveRequest: { organizationId } },
    include: { leaveRequest: { select: { employeeId: true, createdByUserId: true } } },
  });
  if (!row) return null;
  const isOwner = viewer.employeeId != null && row.leaveRequest.employeeId === viewer.employeeId;
  const isFiler = row.leaveRequest.createdByUserId === viewer.userId;
  const manages = viewer.permissions.includes("leave.manage");
  if (!isOwner && !isFiler && !manages) return null;
  const mayRead = isOwner || isFiler || viewer.permissions.includes("leave.medical.view");
  const decider = row.decidedByUserId ? await prisma.user.findUnique({ where: { id: row.decidedByUserId }, select: { firstName: true, lastName: true } }) : null;
  return {
    leaveRequestId,
    status: row.status,
    details: mayRead ? row.details : null,
    detailsHidden: !mayRead && row.details != null,
    decisionNote: row.decisionNote,
    decidedByName: decider ? `${decider.firstName} ${decider.lastName}`.trim() : null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    mayDecide: manages && !isOwner,
  };
}

export type OpenWorkInjury = { leaveRequestId: string; employeeName: string; requestNumber: string | null; reportedAt: string };

/** Reports HR has not decided on. For people who manage leave. */
export async function getOpenWorkInjuries(organizationId: string): Promise<OpenWorkInjury[]> {
  const rows = await prisma.leaveInjuryReport.findMany({
    where: { status: "REPORTED", leaveRequest: { organizationId, status: { notIn: ["REJECTED", "CANCELLED", "WITHDRAWN", "RETURNED"] } } },
    orderBy: { reportedAt: "asc" },
    select: { leaveRequestId: true, reportedAt: true, leaveRequest: { select: { requestNumber: true, employee: { select: { firstName: true, lastName: true } } } } },
  });
  return rows.map((row) => ({ leaveRequestId: row.leaveRequestId, employeeName: `${row.leaveRequest.employee.firstName} ${row.leaveRequest.employee.lastName}`, requestNumber: row.leaveRequest.requestNumber, reportedAt: row.reportedAt.toISOString() }));
}
