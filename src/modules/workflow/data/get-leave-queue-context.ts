import "server-only";

import { prisma } from "@/lib/prisma";
import { getLeaveApproverBalanceContext, getLeaveOverlapHints } from "@/src/modules/hr/data/get-leave-calendar";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

/** Looked up row by row, so a very long list stays quick; the panel shows it for any row. */
const DETAILED_ROWS = 25;

export type LeaveQueueContext = {
  /** Before and after this request; null when the leave has no balance. */
  balance: { before: string; after: string; unit: string } | null;
  /** Others in the same department away on any of the same days, or asking to be. */
  alsoAway: { name: string; startDate: string; endDate: string }[];
};

/**
 * What an approver weighs up, for the requests waiting on them. Pass only ids
 * from the viewer's own queue: those people already see both facts on the
 * request itself.
 */
export async function getLeaveQueueContext(organizationId: string, leaveRequestIds: string[]): Promise<Map<string, LeaveQueueContext>> {
  const ids = [...new Set(leaveRequestIds)].slice(0, DETAILED_ROWS);
  if (ids.length === 0) return new Map();
  const requests = await prisma.leaveRequest.findMany({
    where: { id: { in: ids }, organizationId, employee: staffOnlyEmployeeWhere() },
    select: {
      id: true,
      employeeId: true,
      contractId: true,
      leaveBalanceId: true,
      startDate: true,
      endDate: true,
      requestedQuantity: true,
      extendedQuantity: true,
      leaveType: { select: { name: true, code: true, category: true } },
    },
  });
  const rows = await Promise.all(
    requests.map(async (request): Promise<[string, LeaveQueueContext]> => {
      const startDate = request.startDate.toISOString().slice(0, 10);
      const endDate = request.endDate.toISOString().slice(0, 10);
      const [balance, alsoAway] = await Promise.all([
        getLeaveApproverBalanceContext({
          leaveBalanceId: request.leaveBalanceId,
          employeeId: request.employeeId,
          contractId: request.contractId,
          leaveTypeCategory: request.leaveType.category,
          leaveTypeName: request.leaveType.name,
          leaveTypeCode: request.leaveType.code,
          startDate,
          // Days added past the balance are not taken from it.
          requestedQuantity: String(Math.max(0, Number(request.requestedQuantity) - Number(request.extendedQuantity ?? 0))),
        }).catch(() => null),
        getLeaveOverlapHints({ employeeId: request.employeeId, startDate, endDate, organizationId, excludeRequestId: request.id, forViewer: true }),
      ]);
      return [
        request.id,
        {
          // The days asked for are set aside when leave is submitted, so the balance as it was is what a "no" would give back.
          balance: balance ? { before: balance.availableAfterReject, after: balance.availableAfterApprove, unit: balance.unitLabel } : null,
          alsoAway: alsoAway.map((other) => ({ name: other.employeeName, startDate: other.startDate, endDate: other.endDate })),
        },
      ];
    }),
  );
  return new Map(rows);
}
