import { prisma } from "@/lib/prisma";
import { getDirectReportsForSupervisor } from "@/src/modules/hr/data/get-team-documents";

/**
 * Whose leave balances this person may open (audit M13).
 *
 * HR and people managers (`leave.manage`, `people.manage`): everyone
 * (`null`). An approver with only `leave.approve`: their direct reports,
 * plus anyone whose leave request was routed to them for a decision, so a
 * manager higher up the route can still check the balance behind a request.
 */
export async function getLeaveBalanceViewerScope(viewer: {
  userId: string;
  employeeId: string | null;
  canAny: (...permissions: string[]) => boolean;
}): Promise<ReadonlySet<string> | null> {
  if (viewer.canAny("leave.manage", "people.manage")) {
    return null;
  }

  const [reports, routed] = await Promise.all([
    viewer.employeeId
      ? getDirectReportsForSupervisor(viewer.employeeId)
      : Promise.resolve([]),
    prisma.leaveRequest.findMany({
      where: { approvalSteps: { some: { approverUserId: viewer.userId } } },
      distinct: ["employeeId"],
      select: { employeeId: true },
    }),
  ]);

  return new Set([
    ...reports.map((report) => report.employeeId),
    ...routed.map((request) => request.employeeId),
  ]);
}
