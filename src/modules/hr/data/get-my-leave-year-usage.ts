import { prisma } from "@/lib/prisma";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import type { ContractYearLeaveUsageEvent } from "@/src/modules/hr/lib/contract-year-leave-display";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

/**
 * Leave usage on the employee's live contract, for My Leave year display.
 */
export async function getMyLeaveYearUsage(
  employeeId: string,
): Promise<ContractYearLeaveUsageEvent[]> {
  const contract = await prisma.employmentContract.findFirst({
    where: {
      employeeId,
      ...liveEmploymentContractWhere,
    },
    select: { id: true },
  });

  if (!contract) {
    return [];
  }

  return getEmployeeLeaveYearUsage(employeeId, contract.id);
}
