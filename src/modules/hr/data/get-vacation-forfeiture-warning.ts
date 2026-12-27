import { cache } from "react";

import { getKeptDaysByBalance, lessKept } from "@/src/modules/hr/data/get-kept-leave";
import { prisma } from "@/lib/prisma";
import {
  evaluateVacationForfeitureAlert,
  formatVacationForfeitureMessage,
  VACATION_LEAVE_TYPE_CODE,
  type VacationForfeitureAlert,
} from "@/src/modules/hr/lib/vacation-forfeiture";
import { getLeaveForfeitureSettings } from "@/src/modules/hr/data/get-leave-forfeiture-settings";
import { getCarryWindowUsage } from "@/src/modules/hr/data/get-carry-window-usage";
import { carryForwardExpiryOn } from "@/src/modules/hr/lib/leave-accrual";
import {
  evaluateCarriedOverExpiryAlert,
  formatCarriedOverExpiryMessage,
  type CarriedOverExpiryAlert,
} from "@/src/modules/hr/lib/leave-rules";
import { daysLostAtContractEnd } from "@/src/modules/hr/services/contract-renewal";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type VacationForfeitureWarning = VacationForfeitureAlert & {
  message: string;
};

/**
 * Lightweight read for UI banners (dashboard Needs you, self-service).
 * No contract reconcile / expire writes — scheduled jobs + contract edit
 * paths own that; keep this path side-effect free for home latency.
 */
/** Request-cached: My Leave and the profile extras both ask on one render. */
export const getVacationForfeitureWarningForEmployee = cache(loadVacationForfeitureWarningForEmployee);

async function loadVacationForfeitureWarningForEmployee(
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
      select: { id: true, availableBalance: true, contractId: true, leaveYearBasis: true, leaveType: { select: { organizationId: true, carryForwardAllowed: true, carryIntoRenewal: true, carryForwardLimit: true } } },
    }),
    prisma.employmentContract.findFirst({
      where: {
        employeeId,
        ...liveEmploymentContractWhere,
      },
      select: { endDate: true, employee: { select: { organizationId: true } } },
      orderBy: { startDate: "desc" },
    }),
  ]);

  const noticeDays = currentContract
    ? (await getLeaveForfeitureSettings(currentContract.employee.organizationId)).noticeDays
    : undefined;

  const kept = vacationBalance ? await getKeptDaysByBalance([vacationBalance.id]) : new Map<string, number>();
  const alert = evaluateVacationForfeitureAlert({
    availableVacation: vacationBalance
      ? await daysLostAtContractEnd(prisma, { ...vacationBalance, organizationId: vacationBalance.leaveType.organizationId, available: Number(lessKept(vacationBalance.availableBalance, kept.get(vacationBalance.id))) })
      : 0,
    contractEndDate: currentContract?.endDate ?? null,
    asOf,
    noticeDays,
  });

  if (!alert) {
    return null;
  }

  return {
    ...alert,
    message: formatVacationForfeitureMessage(alert),
  };
}

export type CarriedOverExpiryWarning = CarriedOverExpiryAlert & {
  leaveTypeName: string;
  message: string;
};

/**
 * Carried-over leave in this person's current leave years that will be lost
 * at its take-by date within the notice days. Read only (no writes).
 * `employeeName` set: the message is worded for HR or the reporting officer.
 */
export async function getCarriedOverExpiryWarningsForEmployee(
  employeeId: string,
  options: { asOf?: Date; employeeName?: string } = {},
): Promise<CarriedOverExpiryWarning[]> {
  const asOf = options.asOf ?? new Date();
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { organizationId: true },
  });
  if (!employee) return [];
  const settings = await getLeaveForfeitureSettings(employee.organizationId);
  if (!settings.warnCarriedOver) return [];

  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      employeeId,
      supersededAt: null,
      carriedForward: { gt: 0 },
      availableBalance: { gt: 0 },
      cycleStart: { lte: asOf },
      cycleEnd: { gte: asOf },
      contract: liveEmploymentContractWhere,
      leaveType: { isActive: true, carryForwardAllowed: true, carryForwardExpiryDays: { not: null } },
    },
    select: {
      id: true,
      cycleStart: true,
      carriedForward: true,
      availableBalance: true,
      taken: true,
      reserved: true,
      leaveType: { select: { name: true, carryForwardExpiryDays: true } },
    },
  });

  const kept = await getKeptDaysByBalance(balances.map((balance) => balance.id));
  const used = await getCarryWindowUsage(
    balances.map((balance) => ({
      id: balance.id,
      taken: balance.taken,
      reserved: balance.reserved,
      expiresOn: carryForwardExpiryOn(balance.cycleStart, balance.leaveType.carryForwardExpiryDays ?? 0),
    })),
  );
  const warnings: CarriedOverExpiryWarning[] = [];
  for (const balance of balances) {
    const days = balance.leaveType.carryForwardExpiryDays;
    const alert = evaluateCarriedOverExpiryAlert({
      carriedForward: balance.carriedForward.toString(),
      availableBalance: lessKept(balance.availableBalance, kept.get(balance.id)),
      used: used.get(balance.id) ?? 0,
      expiresOn: days ? carryForwardExpiryOn(balance.cycleStart, days) : null,
      asOf,
      noticeDays: settings.noticeDays,
    });
    if (!alert) continue;
    warnings.push({
      ...alert,
      leaveTypeName: balance.leaveType.name,
      message: formatCarriedOverExpiryMessage(alert, {
        leaveTypeName: balance.leaveType.name,
        employeeName: options.employeeName,
      }),
    });
  }
  return warnings;
}
