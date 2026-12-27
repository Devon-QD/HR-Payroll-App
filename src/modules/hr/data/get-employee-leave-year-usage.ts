import { cache } from "react";

import { balanceDaysOf } from "@/src/modules/hr/lib/sick-case";
import { LeaveRequestStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isLeavePeriodStarted } from "@/src/modules/hr/lib/leave-balance-math";
import type { ContractYearLeaveUsageEvent } from "@/src/modules/hr/lib/contract-year-leave-display";

const CONSUMING_STATUSES: LeaveRequestStatus[] = [
  LeaveRequestStatus.SUBMITTED,
  LeaveRequestStatus.PENDING_APPROVAL,
  LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
  LeaveRequestStatus.MANAGER_APPROVED,
  LeaveRequestStatus.APPROVED,
  LeaveRequestStatus.RECEIVED,
];

/**
 * Leave usage on a specific employment contract, for contract-year display.
 */
async function loadEmployeeLeaveYearUsage(
  employeeId: string,
  contractId: string,
): Promise<ContractYearLeaveUsageEvent[]> {
  const asOf = new Date();

  const requests = await prisma.leaveRequest.findMany({
    where: {
      employeeId,
      contractId,
      status: { in: CONSUMING_STATUSES },
    },
    select: {
      startDate: true,
      requestedQuantity: true,
      extendedQuantity: true,
      vacationSliceQuantity: true,
      ownBalanceQuantity: true,
      linkedLeaveType: { select: { code: true, category: true } },
      status: true,
      leaveType: {
        select: {
          code: true,
          category: true,
        },
      },
    },
  });

  return requests.flatMap((request) => {
    // Extended sick days take nothing from the balance.
    const quantity = request.ownBalanceQuantity == null ? balanceDaysOf(request) : Number(request.ownBalanceQuantity.toString());
    const slice =
      request.vacationSliceQuantity == null
        ? null
        : Number(request.vacationSliceQuantity.toString());

    const isTerminalTaken =
      request.status === LeaveRequestStatus.APPROVED ||
      request.status === LeaveRequestStatus.RECEIVED;

    let bucket: "reserved" | "taken" = "reserved";
    if (isTerminalTaken) {
      bucket = isLeavePeriodStarted(request.startDate, asOf)
        ? "taken"
        : "reserved";
    }

    const linked = request.linkedLeaveType;
    const own = {
      leaveTypeCategory: request.leaveType.category,
      leaveTypeCode: request.leaveType.code,
      startDate: request.startDate.toISOString().slice(0, 10),
      quantity: Number.isFinite(quantity) ? quantity : 0,
      vacationSliceQuantity:
        !linked && slice != null && Number.isFinite(slice) ? slice : null,
      bucket,
    };
    // Days from another leave are that leave's own use.
    return linked && slice
      ? [own, { ...own, leaveTypeCategory: linked.category, leaveTypeCode: linked.code, quantity: slice }]
      : [own];
  });
}

/** Request-cached: one page asks for the same contract's usage up to 4 times. */
export const getEmployeeLeaveYearUsage = cache(loadEmployeeLeaveYearUsage);
