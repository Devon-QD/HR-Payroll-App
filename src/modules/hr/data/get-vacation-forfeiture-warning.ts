import { prisma } from "@/lib/prisma";
import {
  evaluateVacationForfeitureAlert,
  formatVacationForfeitureMessage,
  VACATION_LEAVE_TYPE_CODE,
  type VacationForfeitureAlert,
} from "@/src/modules/hr/lib/vacation-forfeiture";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type VacationForfeitureWarning = VacationForfeitureAlert & {
  message: string;
};

/**
 * Lightweight read for UI banners (dashboard Needs you, self-service).
 * No contract reconcile / expire writes — scheduled jobs + contract edit
 * paths own that; keep this path side-effect free for home latency.
 */
export async function getVacationForfeitureWarningForEmployee(
  employeeId: string,
  asOf: Date = new Date(),
): Promise<VacationForfeitureWarning | null> {
  const [vacationBalance, currentContract] = await Promise.all([
    prisma.employeeLeaveBalance.findFirst({
      where: {
        supersededAt: null,
        employeeId,
        contract: liveEmploymentContractWhere,
        leaveType: {
          code: VACATION_LEAVE_TYPE_CODE,
          isActive: true,
        },
        // Not a later leave year opened early for leave booked ahead.
        cycleStart: { lte: asOf },
      },
      // The leave year in progress (leave and contract years have one row each).
      orderBy: { cycleStart: "desc" },
      select: { availableBalance: true },
    }),
    prisma.employmentContract.findFirst({
      where: {
        employeeId,
        ...liveEmploymentContractWhere,
      },
      select: { endDate: true },
      orderBy: { startDate: "desc" },
    }),
  ]);

  const alert = evaluateVacationForfeitureAlert({
    availableVacation: vacationBalance?.availableBalance.toString() ?? "0",
    contractEndDate: currentContract?.endDate ?? null,
    asOf,
  });

  if (!alert) {
    return null;
  }

  return {
    ...alert,
    message: formatVacationForfeitureMessage(alert),
  };
}
