import { prisma } from "@/lib/prisma";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import { computeContractYearLeaveDisplay } from "@/src/modules/hr/lib/contract-year-leave-display";
import { carriesIntoRenewal, findRenewal } from "@/src/modules/hr/services/contract-renewal";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";
import { leaveKind, roundDays, type LeaveKind } from "@/src/modules/hr/lib/contract-year-leave";
import { previewYearEndLoss, utcDay } from "@/src/modules/hr/lib/leave-year";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

/** This contract year's figures for one leave type (fixed-term contract staff). */
export type ContractYearLeaveFigures = {
  /** 1-based contract year. */
  index: number;
  /** ISO days. */
  start: string;
  end: string;
  contractEnd: string;
  /** This contract year's own allowance. */
  allowance: number;
  /** Vacation rolled in from earlier contract years. */
  carriedIn: number;
  /** Taken, approved or waiting for approval in this contract year. */
  used: number;
  left: number;
  /** Last contract year: anything unused is lost when the contract ends. */
  isLast: boolean;
  /** Last contract year, and a renewal is agreed that unused days carry into. */
  intoRenewal: boolean;
  /** Unused days roll into the next contract year (vacation). */
  rollsOver: boolean;
};

export type YearEndLeavePreviewRow = {
  balanceId: string;
  leaveTypeId: string;
  leaveTypeName: string;
  kind: LeaveKind;
  /** ISO day the leave year ends. */
  cycleEnd: string;
  available: number;
  carried: number;
  lost: number;
  /** ISO day carried leave must be used by (null: no time limit). */
  carryUseBy: string | null;
  /** The contract ends with this cycle, so nothing can carry over. */
  contractEnds: boolean;
  /** Set for fixed-term contracts that run by contract year. */
  contractYear: ContractYearLeaveFigures | null;
};

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function num(value: { toString(): string } | null | undefined): number {
  const parsed = Number(value?.toString() ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * For My Profile → Leave: how much of each current balance will carry into
 * the next leave year and how much will be lost, using the same rules as the
 * carry-forward job (leave type carry-over limit and expiry). Based on the
 * balance today; leave approved or booked before then reduces the loss.
 *
 * Fixed-term contracts that run by contract year also get this contract
 * year's allowance, used and left — from the contract-year balance, or (for a
 * contract still on one whole-contract balance) from its contract leave-year
 * table, as the balances list shows it.
 */
export async function getYearEndLeavePreview(
  employeeId: string,
  asOf: Date = new Date(),
): Promise<YearEndLeavePreviewRow[]> {
  const today = utcDay(asOf);
  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      supersededAt: null,
      employeeId,
      cycleStart: { lte: today },
      cycleEnd: { gte: today },
      contract: liveEmploymentContractWhere,
      // Board members never get leave (rows, if any, are ignored).
      employee: staffOnlyEmployeeWhere(),
      leaveType: { isActive: true, requiresBalance: true },
    },
    select: {
      id: true,
      leaveTypeId: true,
      contractId: true,
      cycleStart: true,
      cycleEnd: true,
      entitlement: true,
      carriedForward: true,
      taken: true,
      reserved: true,
      availableBalance: true,
      leaveYearBasis: true,
      contract: {
        select: {
          startDate: true,
          endDate: true,
          leaveYears: {
            orderBy: { yearIndex: "asc" },
            select: {
              yearIndex: true,
              periodStart: true,
              periodEnd: true,
              vacationDays: true,
              personalDays: true,
              additionalVacationDays: true,
              sickDays: true,
            },
          },
        },
      },
      leaveType: {
        select: {
          name: true,
          code: true,
          category: true,
          sortOrder: true,
          carryForwardAllowed: true,
          carryForwardLimit: true,
          carryForwardExpiryDays: true,
          carryIntoRenewal: true,
          organizationId: true,
        },
      },
    },
    orderBy: [{ leaveType: { sortOrder: "asc" } }, { cycleEnd: "asc" }],
  });

  const rows: YearEndLeavePreviewRow[] = [];
  const seenTypes = new Set<string>();
  const usageByContract = new Map<
    string,
    Awaited<ReturnType<typeof getEmployeeLeaveYearUsage>>
  >();

  for (const balance of balances) {
    if (seenTypes.has(balance.leaveTypeId)) {
      continue;
    }
    seenTypes.add(balance.leaveTypeId);

    const kind = leaveKind(balance.leaveType);
    const contractEnd = balance.contract.endDate;
    const sameContractOnly = balance.leaveYearBasis === "CONTRACT_YEAR";
    let hasNextCycle =
      contractEnd == null ||
      utcDay(contractEnd).getTime() > utcDay(balance.cycleEnd).getTime();

    if (!hasNextCycle && !sameContractOnly) {
      // A renewal may already have its own balance to carry into.
      const nextDay = new Date(utcDay(balance.cycleEnd));
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const successor = await prisma.employeeLeaveBalance.findFirst({
        where: {
          supersededAt: null,
          employeeId,
          leaveTypeId: balance.leaveTypeId,
          cycleStart: { gte: nextDay },
        },
        select: { id: true },
      });
      hasNextCycle = successor != null;
    }

    let intoRenewal = false;
    if (!hasNextCycle && sameContractOnly && carriesIntoRenewal(balance.leaveType)) {
      const { serviceBreakDays } = await loadOrganizationLeaveCounting(prisma, balance.leaveType.organizationId);
      intoRenewal = (await findRenewal(prisma, balance.contractId, serviceBreakDays))?.agreed ?? false;
      hasNextCycle = intoRenewal;
    }

    let contractYear: ContractYearLeaveFigures | null = null;
    let cycleEnd = balance.cycleEnd;
    let available = num(balance.availableBalance);

    if (sameContractOnly && contractEnd) {
      // A contract-year balance: the row is this contract year.
      const years = balance.contract.leaveYears;
      const index =
        years.find(
          (year) =>
            utcDay(year.periodStart).getTime() <= today.getTime() &&
            (year.periodEnd == null || utcDay(year.periodEnd).getTime() >= today.getTime()),
        )?.yearIndex ?? null;
      contractYear = {
        index: index ?? 0,
        start: isoDay(balance.cycleStart),
        end: isoDay(balance.cycleEnd),
        contractEnd: isoDay(contractEnd),
        allowance: num(balance.entitlement),
        carriedIn: num(balance.carriedForward),
        used: roundDays(num(balance.taken) + num(balance.reserved)),
        left: available,
        isLast: !hasNextCycle,
        intoRenewal,
        rollsOver: hasNextCycle && balance.leaveType.carryForwardAllowed,
      };
    } else if (
      contractEnd &&
      balance.leaveYearBasis == null &&
      balance.contract.leaveYears.length > 1 &&
      kind !== "OTHER"
    ) {
      // Still one balance for the whole contract: show this contract year
      // from the contract's leave-year table (same figures as the list).
      const years = balance.contract.leaveYears.map((year) => ({
        yearIndex: year.yearIndex,
        periodStart: isoDay(year.periodStart),
        periodEnd: year.periodEnd ? isoDay(year.periodEnd) : null,
        vacationDays: year.vacationDays?.toString() ?? null,
        personalDays: year.personalDays?.toString() ?? null,
        additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
        sickDays: year.sickDays?.toString() ?? null,
      }));
      const current = balance.contract.leaveYears.find(
        (year) =>
          utcDay(year.periodStart).getTime() <= today.getTime() &&
          (year.periodEnd == null || utcDay(year.periodEnd).getTime() >= today.getTime()),
      );
      if (current?.periodEnd) {
        if (!usageByContract.has(balance.contractId)) {
          usageByContract.set(
            balance.contractId,
            await getEmployeeLeaveYearUsage(employeeId, balance.contractId),
          );
        }
        const display = computeContractYearLeaveDisplay({
          leaveTypeCategory: balance.leaveType.category,
          leaveTypeCode: balance.leaveType.code,
          leaveYears: years,
          currentYearIndex: current.yearIndex,
          usage: usageByContract.get(balance.contractId) ?? [],
        });
        if (!display.usedWholeContractBalanceFallback && display.yearGrant != null) {
          const isLast =
            utcDay(current.periodEnd).getTime() >= utcDay(contractEnd).getTime();
          available = roundDays(display.remainingInYear ?? 0);
          cycleEnd = current.periodEnd;
          contractYear = {
            index: current.yearIndex,
            start: isoDay(current.periodStart),
            end: isoDay(current.periodEnd),
            contractEnd: isoDay(contractEnd),
            allowance: display.yearGrant,
            carriedIn: roundDays(display.rolledOverFromPriorYears),
            used: roundDays(display.reservedInYear + display.takenInYear),
            left: available,
            isLast,
            intoRenewal: false,
            // The owner's rule for contract staff: vacation rolls on.
            rollsOver: !isLast && kind === "VACATION",
          };
          hasNextCycle = !isLast;
        }
      }
    }

    // Derived from the leave-year table (still one whole-contract balance):
    // the owner's contract-year rules. Otherwise the carry-forward job's rules.
    const derived = contractYear != null && !sameContractOnly;
    const preview = derived
      ? {
          cycleEnd: utcDay(cycleEnd),
          available: roundDays(Math.max(0, available)),
          carried: contractYear!.rollsOver ? roundDays(Math.max(0, available)) : 0,
          lost: contractYear!.rollsOver ? 0 : roundDays(Math.max(0, available)),
          carryUseBy: null as Date | null,
        }
      : previewYearEndLoss({
          cycleEnd: balance.cycleEnd,
          availableBalance: balance.availableBalance.toString(),
          carryForwardAllowed: balance.leaveType.carryForwardAllowed,
          carryForwardLimit: balance.leaveType.carryForwardLimit?.toString() ?? null,
          carryForwardExpiryDays: balance.leaveType.carryForwardExpiryDays,
          hasNextCycle,
        });

    if (preview.available <= 0 && !contractYear) {
      continue;
    }

    rows.push({
      balanceId: balance.id,
      leaveTypeId: balance.leaveTypeId,
      leaveTypeName: balance.leaveType.name,
      kind,
      cycleEnd: isoDay(preview.cycleEnd),
      available: preview.available,
      carried: preview.carried,
      lost: preview.lost,
      carryUseBy: preview.carryUseBy ? isoDay(preview.carryUseBy) : null,
      contractEnds: !hasNextCycle,
      contractYear,
    });
  }

  return rows;
}
