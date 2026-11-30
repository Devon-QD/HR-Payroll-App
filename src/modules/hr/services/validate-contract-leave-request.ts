import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { leaveBalanceCycleKey } from "@/src/modules/hr/lib/leave-balance-cycle-key";
import {
  assertPersonalLeaveSliceFits,
  planPersonalLeaveFromVacation,
} from "@/src/modules/hr/lib/personal-leave-from-vacation";
import { isLeaveDocumentRequired } from "@/src/modules/hr/lib/leave-document-requirement";
import { calculateLeaveDays } from "@/src/modules/hr/services/calculate-leave-days";
import { findContractVacationLeaveBalance } from "@/src/modules/hr/services/apply-vacation-slice-movement";

export type ValidatedContractLeaveRequest = {
  employeeId: string;
  contractId: string;
  leaveTypeId: string;
  leaveBalanceId: string | null;
  requestedQuantity: Prisma.Decimal;
  requiresDocument: boolean;
  days: {
    leaveDate: Date;
    quantity: Prisma.Decimal;
    isWorkingDay: boolean;
    isPublicHoliday: boolean;
  }[];
  /**
   * Quantity also reserved/taken on the VACATION balance for PERSONAL slice
   * requests. Null when this request does not deduct vacation.
   * Requires prisma generate after LeaveRequest.vacationSliceQuantity lands.
   */
  vacationSliceQuantity: Prisma.Decimal | null;
  /** Vacation balance id when vacationSliceQuantity is set; else null. */
  vacationLeaveBalanceId: string | null;
};

type ContractLeaveYearRow = {
  periodStart: Date;
  periodEnd: Date | null;
  personalDays: Prisma.Decimal | null;
};

/**
 * Load EmploymentContractLeaveYear rows. The delegate may be missing until
 * prisma generate after the schema agent lands — treat as no year rows.
 */
async function loadContractLeaveYears(
  contractId: string,
): Promise<ContractLeaveYearRow[]> {
  const leaveYearDelegate = (
    prisma as unknown as {
      employmentContractLeaveYear?: {
        findMany: (args: {
          where: { contractId: string };
          select: {
            periodStart: true;
            periodEnd: true;
            personalDays: true;
          };
          orderBy: { yearIndex: "asc" };
        }) => Promise<ContractLeaveYearRow[]>;
      };
    }
  ).employmentContractLeaveYear;

  if (!leaveYearDelegate) {
    return [];
  }

  return leaveYearDelegate.findMany({
    where: { contractId },
    select: {
      periodStart: true,
      periodEnd: true,
      personalDays: true,
    },
    orderBy: { yearIndex: "asc" },
  });
}

export async function validateContractLeaveRequest({
  employeeId,
  contractId,
  leaveTypeId,
  startDate,
  endDate,
  skipNotice = false,
}: {
  employeeId: string;
  contractId: string;
  leaveTypeId: string;
  startDate: Date;
  endDate: Date;
  /** When true, bypass minimumNoticeDays (historical / cutover entry). */
  skipNotice?: boolean;
}): Promise<ValidatedContractLeaveRequest> {
  const contract = await prisma.employmentContract.findFirst({
    where: {
      id: contractId,
      employeeId,
    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      employee: {
        select: {
          organizationId: true,
        },
      },
    },
  });

  if (!contract) {
    throw new Error("The selected employment contract is invalid.");
  }

  if (!contract.endDate) {
    throw new Error("The selected contract does not have an end date.");
  }

  if (startDate < contract.startDate || endDate > contract.endDate) {
    throw new Error(
      "The leave request must fall entirely within the selected contract period.",
    );
  }

  const leaveType = await prisma.leaveType.findFirst({
    where: {
      id: leaveTypeId,
      isActive: true,
    },
    select: {
      id: true,
      category: true,
      requiresBalance: true,
      allowsNegativeBalance: true,
      maximumConsecutiveDays: true,
      requiresDocument: true,
      documentRequiredAfter: true,
      minimumNoticeDays: true,
    },
  });

  if (!leaveType) {
    throw new Error("The selected leave type is invalid or inactive.");
  }

  if (!skipNotice && leaveType.minimumNoticeDays > 0) {
    const today = new Date();
    const todayUtc = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );
    const noticeCutoff = new Date(todayUtc);
    noticeCutoff.setUTCDate(
      noticeCutoff.getUTCDate() + leaveType.minimumNoticeDays,
    );

    if (startDate < noticeCutoff) {
      throw new Error(
        `This leave type requires at least ${leaveType.minimumNoticeDays} day(s) notice.`,
      );
    }
  }

  const holidayDates = await getOrganizationHolidayDatesInRange({
    organizationId: contract.employee.organizationId,
    startDate,
    endDate,
  });

  const calculation = calculateLeaveDays({
    startDate,
    endDate,
    holidayDates,
    category: leaveType.category,
  });

  if (calculation.requestedQuantity.lte(0)) {
    throw new Error("The selected dates do not include any working days.");
  }

  if (
    leaveType.maximumConsecutiveDays &&
    calculation.requestedQuantity.gt(leaveType.maximumConsecutiveDays)
  ) {
    throw new Error(
      `This leave type permits a maximum of ${leaveType.maximumConsecutiveDays.toString()} consecutive working days.`,
    );
  }

  // Threshold uses calculated leave quantity (SICK sandwich included), not
  // calendar span. documentRequiredAfter means strictly after N days (> N).
  const documentRequired = isLeaveDocumentRequired({
    requiresDocument: leaveType.requiresDocument,
    documentRequiredAfter: leaveType.documentRequiredAfter?.toString() ?? null,
    requestedQuantity: calculation.requestedQuantity.toString(),
  });

  const balance = await prisma.employeeLeaveBalance.findFirst({
    where: leaveBalanceCycleKey({
      contractId,
      leaveTypeId,
      cycleStart: contract.startDate,
      cycleEnd: contract.endDate,
    }),
    select: {
      id: true,
      availableBalance: true,
    },
  });

  if (leaveType.requiresBalance && !balance) {
    throw new Error(
      "No leave balance exists for this contract and leave type.",
    );
  }

  if (
    leaveType.requiresBalance &&
    balance &&
    !leaveType.allowsNegativeBalance &&
    calculation.requestedQuantity.gt(balance.availableBalance)
  ) {
    throw new Error(
      `The requested leave exceeds the available balance of ${balance.availableBalance.toString()} days.`,
    );
  }

  const leaveYears = await loadContractLeaveYears(contractId);
  const slicePlan = planPersonalLeaveFromVacation({
    leaveTypeCategory: leaveType.category,
    requestedQuantity: calculation.requestedQuantity.toString(),
    chargeableDays: calculation.days.map((day) => ({
      leaveDate: day.leaveDate,
      quantity: day.quantity.toString(),
    })),
    leaveYears: leaveYears.map((year) => ({
      periodStart: year.periodStart,
      periodEnd: year.periodEnd,
      personalDays:
        year.personalDays == null ? null : year.personalDays.toString(),
    })),
  });

  let vacationSliceQuantity: Prisma.Decimal | null = null;
  let vacationLeaveBalanceId: string | null = null;

  if (slicePlan.vacationSliceQuantity != null) {
    // Fail clearly when vacation balance is missing — never invent one.
    const vacationBalance = await findContractVacationLeaveBalance(prisma, {
      organizationId: contract.employee.organizationId,
      contractId,
      cycleStart: contract.startDate,
      cycleEnd: contract.endDate,
    });

    assertPersonalLeaveSliceFits({
      personalRemaining: balance
        ? balance.availableBalance.toString()
        : "0",
      vacationRemaining: vacationBalance.availableBalance.toString(),
      vacationSliceQuantity: slicePlan.vacationSliceQuantity,
    });

    vacationSliceQuantity = new Prisma.Decimal(slicePlan.vacationSliceQuantity);
    vacationLeaveBalanceId = vacationBalance.id;
  }

  return {
    employeeId,
    contractId,
    leaveTypeId,
    leaveBalanceId: balance?.id ?? null,
    requestedQuantity: calculation.requestedQuantity,
    requiresDocument: documentRequired,
    days: calculation.days,
    vacationSliceQuantity,
    vacationLeaveBalanceId,
  };
}
